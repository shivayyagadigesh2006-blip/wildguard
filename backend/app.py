from __future__ import annotations

import base64
import binascii
import os
import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import quote

ROOT_DIR = Path(__file__).resolve().parent.parent
if str(ROOT_DIR) not in sys.path:
    sys.path.insert(0, str(ROOT_DIR))

import requests
from dotenv import load_dotenv
from flask import Flask, Response, jsonify, request, send_from_directory
from flask_cors import CORS
from bson.errors import InvalidId
from gridfs.errors import NoFile
from werkzeug.exceptions import RequestEntityTooLarge

from backend.detector import (
    AnimalModelDetector,
    ImageTooLargeError,
    InvalidImageError,
    ModelNotConfiguredError,
)
from backend.animal_data import enrich_detection
from backend.knowledge_retrieval import answer_species_question, load_local_knowledge
from backend.mongo_store import MongoStore, load_local_species_catalog
DIST_DIR = ROOT_DIR / "dist"

ATLAS_GUILD_TAXON_IDS: dict[str, int] = {
    "all": 1,
    "mammals": 40151,
    "birds": 3,
    "reptiles": 26036,
    "amphibians": 20978,
    "marine": 47178,
    "insects": 47158,
    "arachnids": 47119,
    "molluscs": 47115,
}


def resolve_atlas_taxon_id(guild: str | None) -> int:
    if not guild:
        return 1
    return ATLAS_GUILD_TAXON_IDS.get(guild.strip().lower(), 1)


def _to_title_case(value: str) -> str:
    return " ".join(
        word[:1].upper() + word[1:].lower()
        for word in value.strip().split()
        if word
    )


def normalize_atlas_taxa_response(raw_results: Any) -> list[dict[str, Any]]:
    if not isinstance(raw_results, list):
        return []

    seen: set[int] = set()
    entries: list[dict[str, Any]] = []
    for item in raw_results:
        if not isinstance(item, dict):
            continue
        taxon_id = item.get("id")
        scientific_name = item.get("name")
        if not isinstance(taxon_id, int) or taxon_id in seen:
            continue
        if not isinstance(scientific_name, str) or not scientific_name.strip():
            continue

        seen.add(taxon_id)
        scientific_name = scientific_name.strip()

        raw_common = item.get("preferred_common_name")
        common_name = (
            _to_title_case(raw_common)
            if isinstance(raw_common, str) and raw_common.strip()
            else scientific_name
        )

        conservation_obj = item.get("conservation_status")
        raw_status = (
            conservation_obj.get("status_name")
            if isinstance(conservation_obj, dict)
            else None
        )
        conservation_status = (
            _to_title_case(raw_status)
            if isinstance(raw_status, str) and raw_status.strip()
            else "Documented Taxon"
        )

        photo_obj = item.get("default_photo")
        photo_url = None
        if isinstance(photo_obj, dict):
            if isinstance(photo_obj.get("medium_url"), str) and photo_obj["medium_url"]:
                photo_url = photo_obj["medium_url"]
            elif isinstance(photo_obj.get("url"), str) and photo_obj["url"]:
                photo_url = photo_obj["url"]

        obs_count = item.get("observations_count")
        wiki_url = item.get("wikipedia_url")
        iconic_name = item.get("iconic_taxon_name")

        entries.append(
            {
                "id": taxon_id,
                "commonName": common_name,
                "scientificName": scientific_name,
                "taxonomicClass": (
                    iconic_name if isinstance(iconic_name, str) and iconic_name else "Animalia"
                ),
                "conservationStatus": conservation_status,
                "observationsCount": (
                    obs_count if isinstance(obs_count, int) and obs_count >= 0 else 0
                ),
                "photoUrl": photo_url,
                "wikipediaUrl": wiki_url if isinstance(wiki_url, str) and wiki_url else None,
            }
        )
    return entries


def _extract_image_from_request() -> tuple[bytes, str, str]:
    """Extract raw image bytes, mimeType, and sourceType from multipart or JSON request."""
    if request.files:
        file_storage = request.files.get("image") or request.files.get("file")
        if file_storage is None:
            raise ValueError("Multipart upload must include an 'image' or 'file' field.")
        image_bytes = file_storage.read()
        if not image_bytes:
            raise ValueError("Uploaded image file is empty.")
        mime_type = file_storage.mimetype or "image/jpeg"
        source_type = request.form.get("sourceType", "upload")
        return image_bytes, mime_type, source_type

    payload = request.get_json(cache=False, silent=True) or {}
    image_base64 = payload.get("imageBase64")
    if not isinstance(image_base64, str) or not image_base64.strip():
        raise ValueError(
            "A live camera frame or uploaded wildlife image is required for detection."
        )

    mime_type = payload.get("mimeType")
    if not isinstance(mime_type, str) or not mime_type.strip():
        mime_type = "image/jpeg"

    if "," in image_base64:
        header, encoded = image_base64.split(",", 1)
        if "image/" in header and ";" in header:
            extracted_mime = header.split(":", 1)[-1].split(";", 1)[0].strip()
            if extracted_mime:
                mime_type = extracted_mime
    else:
        encoded = image_base64

    try:
        image_bytes = base64.b64decode(encoded, validate=True)
    except (binascii.Error, ValueError) as exc:
        raise ValueError("Invalid base64 image payload.") from exc

    if not image_bytes:
        raise ValueError("Decoded image payload is empty.")

    source_type = payload.get("sourceType")
    if not isinstance(source_type, str) or not source_type.strip():
        source_type = "upload"

    return image_bytes, mime_type, source_type


def create_app(
    detector: AnimalModelDetector | None = None,
    mongo_store: MongoStore | None = None,
    load_env: bool = True,
) -> Flask:
    if load_env:
        load_dotenv(ROOT_DIR / ".env")
        load_dotenv(ROOT_DIR / ".env.local", override=True)

    app = Flask(__name__, static_folder=None)
    app.config["MAX_CONTENT_LENGTH"] = 21 * 1024 * 1024
    configured_origins = os.getenv("CORS_ALLOWED_ORIGINS", "").strip()
    allowed_origins = (
        [origin.strip() for origin in configured_origins.split(",") if origin.strip()]
        if configured_origins
        else [
            "http://localhost:3001",
            "http://127.0.0.1:3001",
            "https://localhost",
        ]
    )
    CORS(app, resources={r"/api/*": {"origins": allowed_origins}})

    active_detector = detector or AnimalModelDetector()
    active_mongo = mongo_store
    if load_env and active_mongo is None:
        active_mongo = MongoStore.from_environment()
        if active_mongo is not None:
            active_mongo.initialize()

    @app.errorhandler(RequestEntityTooLarge)
    def request_too_large(_error: RequestEntityTooLarge) -> Response | tuple[Response, int]:
        if request.path.startswith("/api/"):
            return (
                jsonify(
                    {
                        "error": "Request body exceeds the 21 MiB limit.",
                        "code": "REQUEST_TOO_LARGE",
                    }
                ),
                413,
            )
        return _error

    @app.get("/api/health")
    def health() -> tuple[Response, int]:
        model_info = active_detector.status()
        return (
            jsonify(
                {
                    "status": "ok",
                    "backend": "flask",
                    "databaseConfigured": active_mongo is not None,
                    **model_info,
                }
            ),
            200,
        )

    @app.get("/api/wildlife/model-status")
    def model_status() -> tuple[Response, int]:
        return (
            jsonify(
                {
                    **active_detector.status(),
                    "databaseConfigured": active_mongo is not None,
                }
            ),
            200,
        )

    @app.post("/api/wildlife/model/reload")
    def reload_model() -> tuple[Response, int]:
        status = active_detector.reload()
        return jsonify(status), 200

    @app.get("/api/species/catalog")
    def species_catalog() -> tuple[Response, int]:
        if active_mongo is None:
            return jsonify({"source": "local", "species": load_local_species_catalog()}), 200
        try:
            return jsonify({"source": "mongodb", "species": active_mongo.get_species_catalog()}), 200
        except Exception:
            app.logger.exception("Failed to load species catalogue from MongoDB.")
            return jsonify({"error": "Unable to load the species catalogue from MongoDB."}), 503

    @app.post("/api/wildlife/knowledge")
    def wildlife_knowledge() -> tuple[Response, int]:
        payload = request.get_json(silent=True)
        if not isinstance(payload, dict):
            return jsonify({"error": "A JSON request body is required."}), 400
        animal_name = payload.get("animal")
        question = payload.get("question")
        if not isinstance(animal_name, str) or not animal_name.strip():
            return jsonify({"error": "An animal name is required."}), 400
        if not isinstance(question, str) or not question.strip():
            return jsonify({"error": "A question is required."}), 400
        animal_name = animal_name.strip()
        question = question.strip()
        if len(animal_name) > 120 or len(question) > 500:
            return jsonify({"error": "Animal name or question exceeds the allowed length."}), 400

        try:
            if active_mongo is not None:
                species_records, guide_records = active_mongo.get_knowledge_records(
                    animal_name
                )
            else:
                species_records, guide_records = load_local_knowledge()
            result = answer_species_question(
                animal_name, question, species_records, guide_records
            )
        except Exception:
            app.logger.exception("Failed to retrieve wildlife knowledge.")
            return jsonify({"error": "Unable to retrieve wildlife knowledge."}), 503
        if result is None:
            return jsonify({"error": "No local wildlife information matched this species."}), 404
        return jsonify(result), 200

    @app.get("/api/wildlife/detections")
    def wildlife_detections() -> tuple[Response, int]:
        if active_mongo is None:
            return jsonify({"source": "local", "records": []}), 200
        try:
            records = active_mongo.get_recent_detections()
        except Exception:
            app.logger.exception("Failed to load persisted wildlife detections.")
            return jsonify({"error": "Unable to load detection history from MongoDB."}), 503
        return jsonify({"source": "mongodb", "records": records}), 200

    @app.get("/api/species/photos/<file_id>")
    def species_photo(file_id: str) -> Response | tuple[Response, int]:
        if active_mongo is None:
            return jsonify({"error": "MongoDB is not configured."}), 503
        try:
            image_bytes, mime_type = active_mongo.read_photo(file_id)
        except (InvalidId, NoFile):
            return jsonify({"error": "Species photo not found."}), 404
        except Exception:
            app.logger.exception("Failed to load a species photo from MongoDB.")
            return jsonify({"error": "Unable to load species photo from MongoDB."}), 503
        return Response(image_bytes, mimetype=mime_type)

    @app.post("/api/wildlife/detect")
    def detect_wildlife() -> tuple[Response, int]:
        try:
            image_bytes, mime_type, source_type = _extract_image_from_request()
        except ValueError as err:
            return jsonify({"error": str(err)}), 400

        # Stage 1: Animal Detection & Classification via user-provided model
        try:
            model_result = active_detector.detect_bytes(image_bytes)
        except ImageTooLargeError as err:
            return jsonify({"error": str(err), "code": "IMAGE_TOO_LARGE"}), 413
        except InvalidImageError as err:
            return jsonify({"error": str(err), "code": "INVALID_IMAGE"}), 400
        except ModelNotConfiguredError as err:
            return jsonify({"error": str(err), "code": "MODEL_NOT_LOADED"}), 503
        except Exception as err:
            return jsonify({"error": f"Animal detection model inference failed: {err}"}), 500

        detected_at = datetime.now(timezone.utc).isoformat()
        model_detections = [
            item
            for item in model_result.all_detections
            if isinstance(item, dict)
            and isinstance(item.get("detectionBox"), dict)
            and (
                item["detectionBox"].get("xmax", 0) > item["detectionBox"].get("xmin", 0)
                and item["detectionBox"].get("ymax", 0) > item["detectionBox"].get("ymin", 0)
            )
        ]

        if (
            not model_detections
            and model_result.animal_detected
            and model_result.detection_box.get("xmax", 0) > model_result.detection_box.get("xmin", 0)
            and model_result.detection_box.get("ymax", 0) > model_result.detection_box.get("ymin", 0)
        ):
            model_detections = [
                {
                    "label": model_result.common_name,
                    "rawLabel": model_result.raw_label or model_result.common_name,
                    "confidence": model_result.confidence,
                    "detectionBox": model_result.detection_box,
                    "category": model_result.category,
                }
            ]

        if not model_detections and model_result.model_name.startswith("YOLO ("):
            empty_detection = {
                "animalDetected": False,
                "commonName": "No animal detected",
                "animals": [],
                "scientificName": "",
                "category": "other",
                "confidence": 0.0,
                "detectionBox": {"ymin": 0, "xmin": 0, "ymax": 0, "xmax": 0},
                "observedActivity": "",
                "iucnStatus": "",
                "habitatBiome": "",
                "primaryBehaviorSummary": "",
                "behaviorKeyPoints": [],
                "ecologicalKnowledgePoints": [],
                "acousticAndMovementSignals": "",
                "conservationInsight": "",
            }
            return (
                jsonify(
                    {
                        "source": model_result.model_name,
                        "modelName": model_result.model_name,
                        "detectedAt": detected_at,
                        "detection": empty_detection,
                    }
                ),
                200,
            )

        if not model_detections:
            local_fields = enrich_detection(
                model_result.common_name,
                model_result.category,
                model_result.confidence,
            )
            local_detection = {
                "animalDetected": model_result.animal_detected,
                "commonName": local_fields["commonName"],
                "animals": [
                    {
                        **local_fields,
                        "detectionBox": model_result.detection_box,
                        "modelLabel": model_result.raw_label or model_result.common_name,
                    }
                ] if model_result.animal_detected else [],
                "scientificName": local_fields["scientificName"],
                "category": local_fields["category"],
                "confidence": local_fields["confidence"],
                "detectionBox": model_result.detection_box,
                "observedActivity": local_fields["observedActivity"],
                "iucnStatus": local_fields["iucnStatus"],
                "habitatBiome": local_fields["habitatBiome"],
                "primaryBehaviorSummary": local_fields["primaryBehaviorSummary"],
                "behaviorKeyPoints": local_fields["behaviorKeyPoints"],
                "ecologicalKnowledgePoints": local_fields["ecologicalKnowledgePoints"],
                "acousticAndMovementSignals": local_fields["acousticAndMovementSignals"],
                "conservationInsight": local_fields["conservationInsight"],
            }

            storage = {"saved": False, "reason": "MONGODB_URI is not configured."}
            if active_mongo is not None and model_result.animal_detected:
                try:
                    detection_id = active_mongo.save_detection(
                        local_detection,
                        image_bytes,
                        mime_type,
                        source_type,
                        model_result.model_name,
                        detected_at,
                    )
                    storage = {"saved": True, "detectionId": detection_id}
                except Exception:
                    app.logger.exception("Failed to persist a wildlife detection.")
                    return (
                        jsonify(
                            {
                                "error": "Detection completed, but MongoDB could not save it.",
                                "code": "DATABASE_WRITE_FAILED",
                                "detection": local_detection,
                            }
                        ),
                        503,
                    )

            return (
                jsonify(
                    {
                        "source": model_result.model_name,
                        "modelName": model_result.model_name,
                        "storage": storage,
                        "detectedAt": detected_at,
                        "detection": local_detection,
                    }
                ),
                200,
            )

        animals = [
            {
                **enrich_detection(
                    model_detection["label"],
                    model_detection.get("category", "other"),
                    float(model_detection.get("confidence", 0.0)),
                ),
                "detectionBox": model_detection["detectionBox"],
                "modelLabel": model_detection.get("rawLabel") or model_detection["label"],
            }
            for model_detection in model_detections
        ]
        primary_animal = animals[0]
        combined_detection = {
            "animalDetected": True,
            **primary_animal,
            "animals": animals,
            "allDetections": model_result.all_detections,
        }

        storage = {"saved": False, "reason": "MONGODB_URI is not configured."}
        if active_mongo is not None:
            try:
                detection_id = active_mongo.save_detection(
                    combined_detection,
                    image_bytes,
                    mime_type,
                    source_type,
                    model_result.model_name,
                    detected_at,
                )
                storage = {"saved": True, "detectionId": detection_id}
            except Exception:
                app.logger.exception("Failed to persist a wildlife detection.")
                return (
                    jsonify(
                        {
                            "error": "Detection completed, but MongoDB could not save it.",
                            "code": "DATABASE_WRITE_FAILED",
                            "detection": combined_detection,
                        }
                    ),
                    503,
                )

        return (
            jsonify(
                {
                    "source": model_result.model_name,
                    "modelName": model_result.model_name,
                    "storage": storage,
                    "detectedAt": detected_at,
                    "detection": combined_detection,
                }
            ),
            200,
        )

    @app.get("/api/species/atlas")
    def species_atlas() -> tuple[Response, int]:
        try:
            q = (request.args.get("q") or "").strip()
            guild = (request.args.get("guild") or "all").strip()
            try:
                page_num = max(1, int(request.args.get("page") or "1"))
            except ValueError:
                page_num = 1
            taxon_id = resolve_atlas_taxon_id(guild)

            if q:
                url = (
                    f"https://api.inaturalist.org/v1/taxa/autocomplete"
                    f"?q={quote(q)}&taxon_id={taxon_id}&per_page=24&locale=en"
                )
            else:
                url = (
                    f"https://api.inaturalist.org/v1/taxa"
                    f"?taxon_id={taxon_id}&rank=species&per_page=24&page={page_num}"
                    f"&order=desc&order_by=observations_count&locale=en"
                )

            upstream = requests.get(
                url,
                headers={"Accept": "application/json", "User-Agent": "WildGuardAI/1.0"},
                timeout=15,
            )
            if not upstream.ok:
                return (
                    jsonify({"error": f"Global species atlas returned status {upstream.status_code}."}),
                    502,
                )

            payload = upstream.json()
            species = normalize_atlas_taxa_response(payload.get("results", []))
            total_results = payload.get("total_results")
            return (
                jsonify(
                    {
                        "species": species,
                        "page": page_num,
                        "totalResults": total_results if isinstance(total_results, int) else len(species),
                    }
                ),
                200,
            )
        except Exception as exc:
            return jsonify({"error": str(exc) or "Unable to reach global species atlas."}), 502

    @app.get("/api/species/detail")
    def species_detail() -> tuple[Response, int]:
        try:
            name = (request.args.get("name") or "").strip()
            if not name:
                return jsonify({"error": "Species name is required."}), 400

            slug = quote("_".join(name.split()))
            wiki_url = f"https://en.wikipedia.org/api/rest_v1/page/summary/{slug}"
            upstream = requests.get(
                wiki_url,
                headers={
                    "Accept": "application/json",
                    "User-Agent": "WildGuardAI/1.0 (Conservation Observatory)",
                },
                timeout=15,
            )
            if not upstream.ok:
                return (
                    jsonify({"error": "Detailed field monograph is not available for this species yet."}),
                    404,
                )

            data = upstream.json()
            thumb = data.get("thumbnail") or {}
            desktop = (data.get("content_urls") or {}).get("desktop") or {}
            return (
                jsonify(
                    {
                        "title": data.get("title") or name,
                        "description": data.get("description") or "Wildlife species",
                        "extract": data.get("extract") or "No field summary available.",
                        "thumbnailUrl": thumb.get("source"),
                        "articleUrl": desktop.get("page"),
                    }
                ),
                200,
            )
        except Exception as exc:
            return jsonify({"error": str(exc) or "Failed to load species monograph."}), 502

    # Serve built Vite production assets if dist/ exists
    @app.route("/", defaults={"req_path": ""})
    @app.route("/<path:req_path>")
    def serve_frontend(req_path: str) -> Any:
        if req_path.startswith("api/"):
            return jsonify({"error": "API route not found."}), 404
        if DIST_DIR.exists():
            candidate = DIST_DIR / req_path
            if req_path and candidate.is_file():
                return send_from_directory(DIST_DIR, req_path)
            index_file = DIST_DIR / "index.html"
            if index_file.exists():
                return send_from_directory(DIST_DIR, "index.html")
        return (
            jsonify(
                {
                    "message": "WildGuard AI Python Flask backend is running.",
                    "frontendDevHint": "Run 'npm run dev' for the Vite frontend (proxied to this Flask server), or run 'npm run build' to serve dist/ directly from Flask.",
                }
            ),
            200,
        )

    return app


def main() -> None:
    app = create_app()
    host = os.getenv("FLASK_HOST", "0.0.0.0")
    port = int(os.getenv("FLASK_PORT", "5000"))
    debug = os.getenv("FLASK_DEBUG", "false").strip().lower() in {"1", "true", "yes"}
    print(f"WildGuard AI Flask backend running at http://localhost:{port}")
    app.run(host=host, port=port, debug=debug)


if __name__ == "__main__":
    main()
