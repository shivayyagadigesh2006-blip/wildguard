from __future__ import annotations

import hashlib
import json
import mimetypes
import os
import re
from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
from typing import Any

from bson import ObjectId
from gridfs import GridFSBucket
from pymongo import ASCENDING, MongoClient

ROOT_DIR = Path(__file__).resolve().parent.parent
GUIDE_FILE = Path(__file__).resolve().parent / "data" / "wild_animals_detailed.json"
CATALOG_FILE = Path(__file__).resolve().parent / "data" / "species_catalog.json"
IMAGE_DIR = ROOT_DIR / "src" / "assets" / "images"

GUIDE_TAXONOMIC_ORDERS = {
    "bison": "Artiodactyla",
    "black bear": "Carnivora",
    "brown bear": "Carnivora",
    "cheetah": "Carnivora",
    "elephant": "Proboscidea",
    "fox": "Carnivora",
    "gazelle": "Artiodactyla",
    "giraffe": "Artiodactyla",
    "gorilla": "Primates",
    "hippo": "Artiodactyla",
    "horse": "Perissodactyla",
    "hyena": "Carnivora",
    "ice bear": "Carnivora",
    "koala": "Diprotodontia",
    "leopard": "Carnivora",
    "lion": "Carnivora",
    "meerkat": "Carnivora",
    "panda": "Carnivora",
    "porcupine": "Rodentia",
    "red wolf": "Carnivora",
    "rhino": "Perissodactyla",
    "tiger": "Carnivora",
    "timber wolf": "Carnivora",
    "warthog": "Artiodactyla",
    "white wolf": "Carnivora",
    "wild boar": "Artiodactyla",
    "zebra": "Perissodactyla",
}


def load_local_species_catalog() -> list[dict[str, Any]]:
    return json.loads(CATALOG_FILE.read_text(encoding="utf-8"))


def _iucn_code(status: str) -> str:
    lowered = status.lower()
    if "critically endangered" in lowered:
        return "CR"
    if "endangered" in lowered:
        return "EN"
    if "vulnerable" in lowered:
        return "VU"
    if "near threatened" in lowered:
        return "NT"
    if "least concern" in lowered:
        return "LC"
    if "data deficient" in lowered:
        return "DD"
    return "NE"


def _scientific_binomial(value: Any) -> str | None:
    parts = str(value or "").strip().lower().split()
    return " ".join(parts[:2]) if len(parts) >= 2 else None


def guide_animal_to_species(animal: dict[str, Any]) -> dict[str, Any]:
    name = str(animal.get("name") or "Unknown animal").split("(")[0].strip()
    scientific_name = str(animal.get("scientific_name") or "")
    taxonomic_order = GUIDE_TAXONOMIC_ORDERS.get(name.casefold(), "Order unavailable")
    status = str(animal.get("conservation_status") or "Not assessed")
    behaviours = animal.get("behaviours")
    physical = animal.get("physical")
    regions = animal.get("regions")
    how_to_treat = animal.get("how_to_treat")
    encounter = (
        how_to_treat.get("if_you_encounter")
        if isinstance(how_to_treat, dict)
        else None
    )
    guide_details = {
        "type": animal.get("type"),
        "habitat": animal.get("habitat"),
        "regions": regions if isinstance(regions, list) else [],
        "diet": animal.get("diet"),
        "physical": physical if isinstance(physical, dict) else {},
        "lifespanWild": animal.get("lifespan_wild"),
        "socialStructure": animal.get("social_structure"),
        "activityPattern": animal.get("activity_pattern"),
        "conservationStatus": status,
        "dangerLevel": animal.get("danger_level"),
        "behaviours": behaviours if isinstance(behaviours, list) else [],
        "communication": animal.get("communication"),
        "reproduction": animal.get("reproduction"),
        "encounterDo": (
            encounter.get("do", []) if isinstance(encounter, dict) else []
        ),
        "encounterDont": (
            encounter.get("dont", []) if isinstance(encounter, dict) else []
        ),
        "ifAttacked": (
            how_to_treat.get("if_attacked") if isinstance(how_to_treat, dict) else None
        ),
        "ifCharged": (
            how_to_treat.get("if_charged") if isinstance(how_to_treat, dict) else None
        ),
        "interestingFacts": animal.get("interesting_facts", []),
        "threats": animal.get("threats", []),
        "importantPoints": animal.get("important_points", []),
    }

    return {
        "id": f"guide-{animal.get('id', name.lower().replace(' ', '-'))}",
        "commonName": name,
        "scientificName": scientific_name,
        "taxonomicClass": "Mammalia",
        "taxonomicOrder": taxonomic_order,
        "family": str(animal.get("type") or "Not specified"),
        "iucnCode": _iucn_code(status),
        "iucnLabel": status,
        "populationTrend": "Not provided in source guide",
        "biome": str(animal.get("habitat") or "Not provided"),
        "geographicRange": ", ".join(regions) if isinstance(regions, list) else "",
        "dietGuild": str(animal.get("diet") or "Not provided"),
        "typicalMass": (
            str(physical.get("weight") or "Not provided")
            if isinstance(physical, dict)
            else "Not provided"
        ),
        "lifespanYears": str(animal.get("lifespan_wild") or "Not provided"),
        "activityPattern": str(animal.get("activity_pattern") or "Not provided"),
        "thumbnailUrl": "",
        "fieldSummary": (
            behaviours[0]
            if isinstance(behaviours, list) and behaviours
            else str(animal.get("type") or "Wildlife species")
        ),
        "acousticAndBehaviorTrait": str(animal.get("communication") or ""),
        "detailedGuide": guide_details,
        "photoId": None,
        "dataSource": "wild_animals_detailed.json",
    }


class MongoStore:
    def __init__(self, uri: str, database_name: str) -> None:
        self._client = MongoClient(uri, serverSelectionTimeoutMS=5000)
        self._database = self._client[database_name]
        self._images = GridFSBucket(self._database, bucket_name="wildlife_images")

    @classmethod
    def from_environment(cls) -> MongoStore | None:
        uri = os.getenv("MONGODB_URI", "").strip()
        if not uri:
            return None
        database_name = os.getenv("MONGODB_DATABASE", "wildguard_ai").strip()
        return cls(uri, database_name or "wildguard_ai")

    def initialize(self) -> None:
        self._client.admin.command("ping")
        self._database.species.create_index([("id", ASCENDING)], unique=True)
        self._database.animal_details.create_index([("id", ASCENDING)], unique=True)
        self._database.detections.create_index([("recordedAt", ASCENDING)])
        self._database.media_assets.create_index([("sha256", ASCENDING)], unique=True)
        self._seed_source_data()

    def _ensure_asset(
        self, filename: str, content: bytes, content_type: str, purpose: str
    ) -> ObjectId:
        digest = hashlib.sha256(content).hexdigest()
        existing = self._database.media_assets.find_one({"sha256": digest})
        if existing:
            return existing["fileId"]

        file_id = self._images.upload_from_stream(
            filename,
            BytesIO(content),
            metadata={"contentType": content_type, "sha256": digest, "purpose": purpose},
        )
        self._database.media_assets.update_one(
            {"sha256": digest},
            {
                "$setOnInsert": {
                    "filename": filename,
                    "fileId": file_id,
                    "contentType": content_type,
                    "purpose": purpose,
                    "sha256": digest,
                }
            },
            upsert=True,
        )
        return file_id

    def _seed_source_data(self) -> None:
        guide = json.loads(GUIDE_FILE.read_text(encoding="utf-8"))
        catalog = load_local_species_catalog()
        guide_bytes = GUIDE_FILE.read_bytes()
        guide_file_id = self._ensure_asset(
            GUIDE_FILE.name, guide_bytes, "application/json", "source-guide"
        )
        self._database.animal_guides.replace_one(
            {"_id": "wild_animals_detailed"},
            {
                "_id": "wild_animals_detailed",
                "filename": GUIDE_FILE.name,
                "fileId": guide_file_id,
                "content": guide,
                "updatedAt": datetime.now(timezone.utc),
            },
            upsert=True,
        )

        species_documents: list[dict[str, Any]] = []
        photo_ids: dict[str, ObjectId] = {}
        for image_path in sorted(IMAGE_DIR.iterdir()):
            if not image_path.is_file() or image_path.suffix.lower() not in {
                ".jpg",
                ".jpeg",
                ".png",
                ".webp",
            }:
                continue
            content_type = mimetypes.guess_type(image_path.name)[0] or "application/octet-stream"
            photo_ids[image_path.name] = self._ensure_asset(
                image_path.name,
                image_path.read_bytes(),
                content_type,
                "species-photo",
            )

        photo_ids_by_binomial: dict[str, ObjectId] = {}
        for entry in catalog:
            document = dict(entry)
            image_name = Path(str(document.get("thumbnailUrl") or "")).name
            image_id = photo_ids.get(image_name)
            if image_id is not None:
                document["photoId"] = image_id
                document["thumbnailUrl"] = f"/api/species/photos/{image_id}"
                binomial = _scientific_binomial(document.get("scientificName"))
                if binomial:
                    photo_ids_by_binomial.setdefault(binomial, image_id)
            else:
                document["photoId"] = None
                document["thumbnailUrl"] = ""
            document["dataSource"] = "species-catalog"
            species_documents.append(document)

        animals = guide.get("animals", [])
        if isinstance(animals, list):
            for animal in animals:
                if not isinstance(animal, dict):
                    continue
                species = guide_animal_to_species(animal)
                binomial = _scientific_binomial(species["scientificName"])
                photo_id = photo_ids_by_binomial.get(binomial) if binomial else None
                detail = dict(animal)
                detail["_id"] = f"guide-{animal.get('id', 'unknown')}"
                detail["photoId"] = photo_id
                self._database.animal_details.replace_one(
                    {"_id": detail["_id"]}, detail, upsert=True
                )
                if photo_id is not None:
                    species["photoId"] = photo_id
                    species["thumbnailUrl"] = f"/api/species/photos/{photo_id}"
                species_documents.append(species)

        for species in species_documents:
            self._database.species.replace_one({"id": species["id"]}, species, upsert=True)

    def get_species_catalog(self) -> list[dict[str, Any]]:
        entries: list[dict[str, Any]] = []
        for record in self._database.species.find({}, {"_id": False}).sort(
            "commonName", ASCENDING
        ):
            item = dict(record)
            photo_id = item.get("photoId")
            item["thumbnailUrl"] = (
                f"/api/species/photos/{photo_id}" if photo_id else ""
            )
            item["photoId"] = str(photo_id) if photo_id else None
            entries.append(item)
        return entries

    def get_knowledge_records(
        self, animal_name: str
    ) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
        pattern = re.escape(animal_name.strip())
        species_query = {
            "$or": [
                {"commonName": {"$regex": pattern, "$options": "i"}},
                {"scientificName": {"$regex": pattern, "$options": "i"}},
            ]
        }
        guide_query = {
            "$or": [
                {"name": {"$regex": pattern, "$options": "i"}},
                {"scientific_name": {"$regex": pattern, "$options": "i"}},
            ]
        }
        species = list(
            self._database.species.find(species_query, {"_id": False}).limit(10)
        )
        guides = list(
            self._database.animal_details.find(guide_query, {"_id": False}).limit(10)
        )
        return species, guides

    def get_recent_detections(self, limit: int = 100) -> list[dict[str, Any]]:
        records: list[dict[str, Any]] = []
        cursor = (
            self._database.detections.find(
                {}, {"imageFileId": False, "imageMimeType": False}
            )
            .sort("recordedAt", -1)
            .limit(limit)
        )
        for document in cursor:
            detection = document.get("detection")
            if not isinstance(detection, dict):
                continue
            animals = detection.get("animals")
            if not isinstance(animals, list):
                animals = [detection] if detection.get("animalDetected") else []

            detection_id = str(document["_id"])
            detected_at = document.get("detectedAt")
            if isinstance(detected_at, datetime):
                detected_at = detected_at.isoformat()
            source_type = (
                "Live Camera"
                if document.get("sourceType") == "camera"
                else "Image Upload"
            )
            for index, animal in enumerate(animals):
                if not isinstance(animal, dict):
                    continue
                records.append(
                    {
                        "id": f"{detection_id}-{index}",
                        "observationId": detection_id,
                        "species": str(animal.get("commonName") or "Unknown animal"),
                        "scientificName": str(
                            animal.get("scientificName") or "Taxon identified via vision"
                        ),
                        "category": str(animal.get("category") or "other"),
                        "sourceType": source_type,
                        "behaviorLabel": str(
                            animal.get("observedActivity") or "Observed in Frame"
                        ),
                        "confidence": animal.get("confidence", 0),
                        "detectedAt": str(detected_at or ""),
                        "summary": str(animal.get("primaryBehaviorSummary") or ""),
                        "iucnStatus": str(animal.get("iucnStatus") or "Status Pending"),
                    }
                )
        return records

    def read_photo(self, file_id: str) -> tuple[bytes, str]:
        stream = self._images.open_download_stream(ObjectId(file_id))
        content_type = "application/octet-stream"
        if isinstance(stream.metadata, dict):
            content_type = str(stream.metadata.get("contentType") or content_type)
        return stream.read(), content_type

    def save_detection(
        self,
        detection: dict[str, Any],
        image_bytes: bytes,
        mime_type: str,
        source_type: str,
        model_name: str,
        detected_at: str,
    ) -> str:
        file_id = self._images.upload_from_stream(
            f"detection-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')}",
            BytesIO(image_bytes),
            metadata={"contentType": mime_type, "purpose": "detection-frame"},
        )
        try:
            result = self._database.detections.insert_one(
                {
                    "detectedAt": detected_at,
                    "recordedAt": datetime.now(timezone.utc),
                    "sourceType": source_type,
                    "modelName": model_name,
                    "imageFileId": file_id,
                    "imageMimeType": mime_type,
                    "detection": detection,
                }
            )
        except Exception:
            self._images.delete(file_id)
            raise
        return str(result.inserted_id)

    def close(self) -> None:
        self._client.close()