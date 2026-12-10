from __future__ import annotations

import base64
import io
import json
from pathlib import Path
from typing import Any

import pytest
from PIL import Image

from backend.app import create_app, normalize_atlas_taxa_response, resolve_atlas_taxon_id
from backend.detector import (
    AnimalModelDetector,
    DetectionOutput,
    ImageTooLargeError,
    InvalidImageError,
    ModelNotConfiguredError,
    clamp_box_to_thousand,
    format_class_label,
    infer_species_category,
    parse_confidence_threshold,
)
from backend.animal_data import enrich_detection, find_animal
from backend.knowledge_retrieval import answer_species_question
from backend.mongo_store import GUIDE_FILE, guide_animal_to_species


class FakeDetector(AnimalModelDetector):
    def __init__(self, result: DetectionOutput | None = None, loaded: bool = True) -> None:
        self._fake_result = result
        self._fake_loaded = loaded
        self.models_dir = Path("backend/models")
        self.custom_module_path = Path("backend/custom_model.py")
        self.confidence_threshold = 0.35
        self.input_size = 224
        self.requested_type = "custom"
        self.configured_model_path = Path("backend/models/fake.pt") if loaded else None
        self.labels_path = None
        self.labels = {0: "bengal_tiger"}
        self._model = object() if loaded else None
        self._loaded_type = "yolo" if loaded else None
        self._load_error = None

    @property
    def is_loaded(self) -> bool:
        return self._fake_loaded

    def detect_bytes(self, image_bytes: bytes) -> DetectionOutput:
        if not self._fake_loaded:
            raise ModelNotConfiguredError("No animal model loaded yet.")
        assert len(image_bytes) > 0
        assert self._fake_result is not None
        return self._fake_result


class FakeMongoStore:
    def __init__(self) -> None:
        self.saved_detection: dict[str, Any] | None = None

    def get_species_catalog(self) -> list[dict[str, str]]:
        return [{"id": "test-species", "commonName": "Test Species"}]

    def get_knowledge_records(
        self, animal_name: str
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        if animal_name.lower() != "test species":
            return [], []
        return (
            [
                {
                    "commonName": "Test Species",
                    "biome": "Temperate forest",
                    "dietGuild": "Omnivore",
                    "fieldSummary": "A test species record.",
                }
            ],
            [],
        )

    def get_recent_detections(self) -> list[dict[str, Any]]:
        return [
            {
                "id": "saved-detection-id-0",
                "observationId": "saved-detection-id",
                "species": "Test Species",
                "scientificName": "Testus species",
                "category": "other",
                "sourceType": "Image Upload",
                "behaviorLabel": "Observed in Frame",
                "confidence": 92.5,
                "detectedAt": "2026-12-10T00:00:00+00:00",
                "summary": "Test summary",
                "iucnStatus": "Status Pending",
            }
        ]

    def read_photo(self, _file_id: str) -> tuple[bytes, str]:
        return b"fake image", "image/jpeg"

    def save_detection(
        self,
        detection: dict[str, object],
        image_bytes: bytes,
        mime_type: str,
        source_type: str,
        model_name: str,
        detected_at: str,
    ) -> str:
        self.saved_detection = {
            "detection": detection,
            "image_bytes": image_bytes,
            "mime_type": mime_type,
            "source_type": source_type,
            "model_name": model_name,
            "detected_at": detected_at,
        }
        return "saved-detection-id"


def make_test_jpeg_base64() -> str:
    image = Image.new("RGB", (200, 100), color=(34, 90, 48))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG")
    encoded = base64.b64encode(buffer.getvalue()).decode("ascii")
    return f"data:image/jpeg;base64,{encoded}"


def test_detector_helpers() -> None:
    assert parse_confidence_threshold("0.45") == pytest.approx(0.45)
    assert parse_confidence_threshold("65") == pytest.approx(0.65)
    assert format_class_label("bengal_tiger") == "Bengal Tiger"
    assert infer_species_category("great_hornbill") == "avian"
    assert infer_species_category("bengal_tiger") == "carnivore"
    assert infer_species_category("asian_elephant") == "herbivore"
    assert clamp_box_to_thousand(20, 10, 180, 90, 200, 100) == {
        "ymin": 100,
        "xmin": 100,
        "ymax": 900,
        "xmax": 900,
    }


def test_health_and_model_status() -> None:
    app = create_app(detector=FakeDetector(loaded=False), load_env=False)
    response = app.test_client().get("/api/health")
    assert response.status_code == 200
    body = response.get_json()
    assert body["status"] == "ok"
    assert body["backend"] == "flask"
    assert body["modelLoaded"] is False


def test_cors_uses_configured_origin_allowlist(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(
        "CORS_ALLOWED_ORIGINS",
        "https://wildguard.example,https://localhost",
    )
    app = create_app(detector=FakeDetector(loaded=False), load_env=False)
    client = app.test_client()

    allowed = client.get(
        "/api/health",
        headers={"Origin": "https://wildguard.example"},
    )
    blocked = client.get(
        "/api/health",
        headers={"Origin": "https://untrusted.example"},
    )

    assert allowed.headers.get("Access-Control-Allow-Origin") == "https://wildguard.example"
    assert "Access-Control-Allow-Origin" not in blocked.headers


def test_species_catalog_and_photo_are_served_from_mongodb_store() -> None:
    app = create_app(
        detector=FakeDetector(loaded=False),
        mongo_store=FakeMongoStore(),
        load_env=False,
    )
    client = app.test_client()

    catalog_response = client.get("/api/species/catalog")
    assert catalog_response.status_code == 200
    assert catalog_response.get_json() == {
        "source": "mongodb",
        "species": [{"id": "test-species", "commonName": "Test Species"}],
    }

    photo_response = client.get("/api/species/photos/test-file-id")
    assert photo_response.status_code == 200
    assert photo_response.data == b"fake image"
    assert photo_response.mimetype == "image/jpeg"


def test_species_catalog_uses_local_data_when_mongodb_is_not_configured() -> None:
    app = create_app(detector=FakeDetector(loaded=False), load_env=False)
    response = app.test_client().get("/api/species/catalog")

    assert response.status_code == 200
    body = response.get_json()
    assert body["source"] == "local"
    assert len(body["species"]) == 11


def test_detection_history_uses_mongodb_when_configured() -> None:
    app = create_app(
        detector=FakeDetector(loaded=False),
        mongo_store=FakeMongoStore(),
        load_env=False,
    )
    response = app.test_client().get("/api/wildlife/detections")

    assert response.status_code == 200
    body = response.get_json()
    assert body["source"] == "mongodb"
    assert body["records"][0]["species"] == "Test Species"


def test_detection_history_is_empty_without_mongodb() -> None:
    app = create_app(detector=FakeDetector(loaded=False), load_env=False)
    response = app.test_client().get("/api/wildlife/detections")

    assert response.status_code == 200
    assert response.get_json() == {"source": "local", "records": []}


def test_offline_rag_retrieves_species_facts_relevant_to_question() -> None:
    response = create_app(detector=FakeDetector(loaded=False), load_env=False).test_client().post(
        "/api/wildlife/knowledge",
        json={"animal": "Bengal Tiger", "question": "What is its habitat?"},
    )
    assert response.status_code == 200
    body = response.get_json()
    assert "habitat" in body["answer"].lower() or "biome" in body["answer"].lower()
    assert "lifespan" not in body["answer"].lower()
    assert body["facts"]
    assert body["sources"]


def test_offline_rag_rejects_missing_question_and_unknown_species() -> None:
    client = create_app(detector=FakeDetector(loaded=False), load_env=False).test_client()

    missing_question = client.post(
        "/api/wildlife/knowledge", json={"animal": "Bengal Tiger"}
    )
    unknown_species = client.post(
        "/api/wildlife/knowledge",
        json={"animal": "Unknown Animal", "question": "What does it eat?"},
    )

    assert missing_question.status_code == 400
    assert unknown_species.status_code == 404


def test_rag_returns_not_found_when_species_is_not_in_retrieved_records() -> None:
    result = answer_species_question("Unknown animal", "What does it eat?", [], [])
    assert result is None


def test_detect_returns_503_when_no_model_loaded() -> None:
    app = create_app(detector=FakeDetector(loaded=False), load_env=False)
    response = app.test_client().post(
        "/api/wildlife/detect",
        json={"imageBase64": make_test_jpeg_base64(), "mimeType": "image/jpeg"},
    )
    assert response.status_code == 503
    assert response.get_json()["code"] == "MODEL_NOT_LOADED"


def test_detect_rejects_non_object_json_payload() -> None:
    app = create_app(detector=FakeDetector(), load_env=False)
    response = app.test_client().post("/api/wildlife/detect", json=[])

    assert response.status_code == 400
    assert response.get_json()["error"].startswith("A live camera frame")


def test_oversized_api_request_returns_json_413() -> None:
    app = create_app(detector=FakeDetector(), load_env=False)
    app.config["MAX_CONTENT_LENGTH"] = 4
    response = app.test_client().post(
        "/api/wildlife/detect",
        data=b"12345",
        content_type="application/json",
    )

    assert response.status_code == 413
    assert response.get_json() == {
        "error": "Request body exceeds the 21 MiB limit.",
        "code": "REQUEST_TOO_LARGE",
    }


def test_detect_returns_400_for_invalid_image_bytes() -> None:
    detector = FakeDetector()

    def reject_image(_image_bytes: bytes) -> DetectionOutput:
        raise InvalidImageError("Uploaded data is not a valid supported image.")

    detector.detect_bytes = reject_image
    app = create_app(detector=detector, load_env=False)
    response = app.test_client().post(
        "/api/wildlife/detect",
        json={"imageBase64": "bm90LWEtanBlZw==", "mimeType": "image/jpeg"},
    )

    assert response.status_code == 400
    assert response.get_json()["code"] == "INVALID_IMAGE"


def test_detect_returns_local_model_detection() -> None:
    detector = FakeDetector(
        result=DetectionOutput(
            animal_detected=True,
            common_name="Bengal Tiger",
            confidence=95.4,
            detection_box={"ymin": 120, "xmin": 200, "ymax": 860, "xmax": 790},
            category="carnivore",
            model_name="YOLO (wildlife.pt)",
            raw_label="bengal_tiger",
        ),
    )
    app = create_app(detector=detector, load_env=False)
    response = app.test_client().post(
        "/api/wildlife/detect",
        json={"imageBase64": make_test_jpeg_base64(), "mimeType": "image/jpeg"},
    )
    assert response.status_code == 200
    body = response.get_json()
    assert body["source"] == "YOLO (wildlife.pt)"
    assert body["detection"]["commonName"] == "Bengal Tiger"
    assert body["detection"]["confidence"] == 95.4


def test_detect_returns_details_for_each_local_detection() -> None:
    detector = FakeDetector(
        result=DetectionOutput(
            animal_detected=True,
            common_name="Bengal Tiger",
            confidence=95.4,
            detection_box={"ymin": 100, "xmin": 50, "ymax": 600, "xmax": 450},
            category="carnivore",
            model_name="YOLO (wildlife.pt)",
            raw_label="bengal_tiger",
            all_detections=[
                {
                    "label": "Bengal Tiger",
                    "rawLabel": "bengal_tiger",
                    "confidence": 95.4,
                    "detectionBox": {"ymin": 100, "xmin": 50, "ymax": 600, "xmax": 450},
                    "category": "carnivore",
                },
                {
                    "label": "Asian Elephant",
                    "rawLabel": "asian_elephant",
                    "confidence": 88.2,
                    "detectionBox": {"ymin": 200, "xmin": 520, "ymax": 900, "xmax": 980},
                    "category": "herbivore",
                },
            ],
        ),
    )
    app = create_app(detector=detector, load_env=False)
    response = app.test_client().post(
        "/api/wildlife/detect",
        json={"imageBase64": make_test_jpeg_base64(), "mimeType": "image/jpeg"},
    )
    animals = response.get_json()["detection"]["animals"]
    assert len(animals) == 2
    assert [animal["commonName"] for animal in animals] == ["Bengal Tiger", "Asian Elephant"]
    assert animals[1]["detectionBox"]["xmax"] == 980
    assert animals[0]["scientificName"] == "Panthera tigris"
    assert animals[1]["scientificName"].startswith("Loxodonta africana")
    assert animals[0]["behaviorKeyPoints"]
    assert animals[1]["iucnStatus"]


def test_detect_persists_frame_and_all_animals_to_mongodb_store() -> None:
    mongo_store = FakeMongoStore()
    detector = FakeDetector(
        result=DetectionOutput(
            animal_detected=True,
            common_name="Bengal Tiger",
            confidence=95.4,
            detection_box={"ymin": 100, "xmin": 50, "ymax": 600, "xmax": 450},
            category="carnivore",
            model_name="YOLO (wildlife.pt)",
            raw_label="bengal_tiger",
            all_detections=[
                {
                    "label": "Bengal Tiger",
                    "rawLabel": "bengal_tiger",
                    "confidence": 95.4,
                    "detectionBox": {"ymin": 100, "xmin": 50, "ymax": 600, "xmax": 450},
                    "category": "carnivore",
                },
                {
                    "label": "Asian Elephant",
                    "rawLabel": "asian_elephant",
                    "confidence": 88.2,
                    "detectionBox": {"ymin": 200, "xmin": 520, "ymax": 900, "xmax": 980},
                    "category": "herbivore",
                },
            ],
        ),
    )
    app = create_app(detector=detector, mongo_store=mongo_store, load_env=False)
    response = app.test_client().post(
        "/api/wildlife/detect",
        json={"imageBase64": make_test_jpeg_base64(), "mimeType": "image/jpeg"},
    )

    assert response.status_code == 200
    assert response.get_json()["storage"] == {
        "saved": True,
        "detectionId": "saved-detection-id",
    }
    assert mongo_store.saved_detection is not None
    stored = mongo_store.saved_detection
    assert len(stored["detection"]["animals"]) == 2
    assert stored["image_bytes"]


def test_classifier_returns_local_prediction_without_box() -> None:
    detector = FakeDetector(
        result=DetectionOutput(
            animal_detected=True,
            common_name="Elephant",
            confidence=100.0,
            detection_box={"ymin": 0, "xmin": 0, "ymax": 0, "xmax": 0},
            category="herbivore",
            model_name="PyTorch (classifier.pth)",
            raw_label="elephant",
        ),
    )
    app = create_app(detector=detector, load_env=False)
    response = app.test_client().post(
        "/api/wildlife/detect",
        json={"imageBase64": make_test_jpeg_base64(), "mimeType": "image/jpeg"},
    )
    body = response.get_json()
    assert body["detection"]["animalDetected"] is True
    assert body["detection"]["commonName"] == "Elephant"
    assert body["detection"]["detectionBox"]["xmax"] == 0


def test_empty_yolo_frame_returns_no_animal() -> None:
    detector = FakeDetector(
        result=DetectionOutput(
            animal_detected=False,
            common_name="No animal detected",
            confidence=0.0,
            detection_box={"ymin": 0, "xmin": 0, "ymax": 0, "xmax": 0},
            model_name="YOLO (wildlife.pt)",
        ),
    )
    app = create_app(detector=detector, load_env=False)
    response = app.test_client().post(
        "/api/wildlife/detect",
        json={"imageBase64": make_test_jpeg_base64(), "mimeType": "image/jpeg"},
    )
    assert response.status_code == 200
    assert response.get_json()["detection"]["animalDetected"] is False


def test_multipart_upload() -> None:
    detector = FakeDetector(
        result=DetectionOutput(
            animal_detected=True,
            common_name="Great Hornbill",
            confidence=89.1,
            detection_box={"ymin": 100, "xmin": 100, "ymax": 900, "xmax": 900},
            category="avian",
            model_name="ONNX (avian.onnx)",
        ),
    )
    app = create_app(detector=detector, load_env=False)
    image = Image.new("RGB", (64, 64), color=(120, 80, 40))
    buffer = io.BytesIO()
    image.save(buffer, format="JPEG")
    buffer.seek(0)
    response = app.test_client().post(
        "/api/wildlife/detect",
        data={"image": (buffer, "hornbill.jpg")},
        content_type="multipart/form-data",
    )
    assert response.status_code == 200
    assert response.get_json()["detection"]["commonName"] == "Great Hornbill"


def test_local_detail_json_matches_detected_animals() -> None:
    elephant = find_animal("Elephant")
    tiger = find_animal("Tiger")
    polar_bear = find_animal("Polar Bear")
    assert elephant is not None
    assert tiger is not None
    assert polar_bear is not None

    enriched = enrich_detection("TIGER", "carnivore", 96.2)
    assert enriched["scientificName"]
    assert enriched["iucnStatus"]
    assert len(enriched["behaviorKeyPoints"]) == 3
    assert len(enriched["ecologicalKnowledgePoints"]) > 0


def test_full_guide_is_normalized_into_species_records() -> None:
    guide = json.loads(GUIDE_FILE.read_text(encoding="utf-8"))
    species = [guide_animal_to_species(animal) for animal in guide["animals"]]
    bison = next(entry for entry in species if entry["commonName"] == "Bison")

    assert len(species) == guide["total_animals"] == 27
    assert bison["iucnCode"] == "NT"
    assert bison["taxonomicOrder"] == "Artiodactyla"
    assert next(entry for entry in species if entry["commonName"] == "Gorilla")[
        "taxonomicOrder"
    ] == "Primates"
    assert next(entry for entry in species if entry["commonName"] == "Zebra")[
        "taxonomicOrder"
    ] == "Perissodactyla"
    assert all(
        entry["taxonomicOrder"] != "Not specified in source guide"
        for entry in species
    )
    assert bison["detailedGuide"]["dangerLevel"] == "High"
    assert bison["detailedGuide"]["importantPoints"]


def test_pytorch_classifier_localizes_and_classifies_multiple_animals(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import torch
    from torchvision.models.detection import FasterRCNN_MobileNet_V3_Large_320_FPN_Weights

    detector = FakeDetector(loaded=True)
    detector.labels = {0: "TIGER", 1: "ELEPHANT"}
    categories = FasterRCNN_MobileNet_V3_Large_320_FPN_Weights.DEFAULT.meta["categories"]

    class FakeObjectDetector:
        def eval(self) -> "FakeObjectDetector":
            return self

        def __call__(self, _images: list[torch.Tensor]) -> list[dict[str, torch.Tensor]]:
            return [{
                "boxes": torch.tensor([[0, 0, 45, 90], [50, 0, 100, 90]], dtype=torch.float32),
                "labels": torch.tensor([categories.index("cat"), categories.index("elephant")]),
                "scores": torch.tensor([0.95, 0.90]),
            }]

    detector._object_detector = FakeObjectDetector()
    monkeypatch.setattr(
        detector,
        "_classify_pytorch_image",
        lambda crop, _torch: (
            __import__("numpy").array([0.95, 0.05])
            if crop.getpixel((0, 0))[0] > crop.getpixel((0, 0))[1]
            else __import__("numpy").array([0.05, 0.95])
        ),
    )
    image = Image.new("RGB", (100, 100))
    for x in range(45):
        for y in range(90):
            image.putpixel((x, y), (255, 0, 0))
    for x in range(50, 100):
        for y in range(90):
            image.putpixel((x, y), (0, 255, 0))

    output = detector._predict_pytorch_multi(image, "test.pth", torch)
    assert output is not None
    assert len(output.all_detections) == 2
    assert {item["label"] for item in output.all_detections} == {"Tiger", "Elephant"}
    assert output.all_detections[0]["detectionBox"] != output.all_detections[1]["detectionBox"]


def test_pytorch_classifier_can_skip_localization(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import numpy as np

    detector = FakeDetector(loaded=True)
    detector.enable_localization = False
    monkeypatch.setattr(
        detector,
        "_predict_pytorch_multi",
        lambda *_args: pytest.fail("Localization should be disabled."),
    )
    monkeypatch.setattr(
        detector,
        "_classify_pytorch_image",
        lambda *_args: np.array([0.95, 0.05]),
    )

    output = detector._predict_pytorch(Image.new("RGB", (100, 100)))

    assert output.animal_detected is True
    assert output.model_name == "PyTorch (fake.pt)"


def test_detector_downscales_and_rejects_oversized_images(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    import io

    monkeypatch.setenv("ANIMAL_MAX_IMAGE_SIDE", "64")
    monkeypatch.setenv("ANIMAL_MAX_IMAGE_PIXELS", "20000")
    detector = AnimalModelDetector(model_type="unsupported", models_dir=Path("missing"))
    detector._model = object()
    detector._loaded_type = "custom"
    seen_sizes: list[tuple[int, int]] = []
    monkeypatch.setattr(
        detector,
        "detect_image",
        lambda image: seen_sizes.append(image.size) or DetectionOutput(
            False, "No animal detected", 0.0, {"ymin": 0, "xmin": 0, "ymax": 0, "xmax": 0}
        ),
    )

    with pytest.raises(InvalidImageError):
        detector.detect_bytes(b"not an image")

    jpeg = io.BytesIO()
    Image.new("RGB", (128, 96)).save(jpeg, format="JPEG")
    detector.detect_bytes(jpeg.getvalue())
    assert seen_sizes == [(64, 48)]

    png = io.BytesIO()
    Image.new("RGB", (256, 192)).save(png, format="PNG")
    with pytest.raises(ImageTooLargeError):
        detector.detect_bytes(png.getvalue())


def test_custom_python_model_hook_end_to_end(tmp_path: Path) -> None:
    custom_file = tmp_path / "custom_model.py"
    custom_file.write_text(
        "def predict(image, labels=None):\n"
        "    return {'animalDetected': True, 'commonName': 'snow_leopard', "
        "'confidence': 0.912, 'detectionBox': {'ymin': 50, 'xmin': 80, "
        "'ymax': 910, 'xmax': 880}}\n",
        encoding="utf-8",
    )
    detector = AnimalModelDetector(model_type="custom", models_dir=tmp_path, custom_module_path=custom_file)
    assert detector.is_loaded is True
    image = Image.new("RGB", (100, 100), color=(200, 200, 200))
    buffer = io.BytesIO()
    image.save(buffer, format="PNG")
    output = detector.detect_bytes(buffer.getvalue())
    assert output.animal_detected is True
    assert output.common_name == "Snow Leopard"
    assert output.confidence == pytest.approx(91.2, abs=0.1)


def test_atlas_helpers() -> None:
    assert resolve_atlas_taxon_id("mammals") == 40151
    assert resolve_atlas_taxon_id("unknown") == 1
    normalized = normalize_atlas_taxa_response(
        [{
            "id": 41967,
            "name": "Panthera uncia",
            "preferred_common_name": "snow leopard",
            "iconic_taxon_name": "Mammalia",
            "observations_count": 1420,
            "conservation_status": {"status_name": "vulnerable"},
            "default_photo": {"medium_url": "https://example.org/snow-leopard.jpg"},
        }]
    )
    assert normalized[0]["commonName"] == "Snow Leopard"
    assert normalized[0]["conservationStatus"] == "Vulnerable"
