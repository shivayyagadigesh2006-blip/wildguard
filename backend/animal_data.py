from __future__ import annotations

import json
import re
import unicodedata
from pathlib import Path
from typing import Any


DATA_FILE = Path(__file__).resolve().parent / "data" / "wild_animals_detailed.json"


def _normalize(value: str) -> str:
    normalized = unicodedata.normalize("NFKD", value)
    normalized = "".join(char for char in normalized if not unicodedata.combining(char))
    normalized = re.sub(r"[^a-z0-9]+", " ", normalized.lower())
    return " ".join(normalized.split())


def _load_animals() -> dict[str, dict[str, Any]]:
    if not DATA_FILE.exists():
        return {}

    payload = json.loads(DATA_FILE.read_text(encoding="utf-8"))
    animals = payload.get("animals") if isinstance(payload, dict) else None
    if not isinstance(animals, list):
        return {}

    aliases = {
        "asian elephant": "elephant",
        "african elephant": "elephant",
        "bengal tiger": "tiger",
        "snow leopard": "leopard",
        "polar bear": "ice bear",
        "ice bear polar bear": "ice bear",
        "polar bear ursus maritimus": "ice bear",
        "ice bear": "ice bear",
        "timber wolf": "timber wolf",
        "white wolf": "white wolf",
        "red wolf": "red wolf",
        "rhinoceros": "rhino",
        "rhino": "rhino",
        "wild boar": "wild boar",
        "bison": "bison",
    }
    lookup: dict[str, dict[str, Any]] = {}
    for animal in animals:
        if not isinstance(animal, dict) or not isinstance(animal.get("name"), str):
            continue
        name = animal["name"]
        names = {name}
        canonical_alias = aliases.get(_normalize(name), _normalize(name))
        names.add(canonical_alias)
        names.add(name.split("(")[0].strip())
        name_normalized = _normalize(name)
        if name_normalized.startswith("ice bear"):
            names.update({"Ice Bear", "Polar Bear"})
        if name_normalized.startswith("rhino"):
            names.update({"Rhino", "Rhinoceros"})
        if name_normalized.startswith("horse"):
            names.update({"Horse", "Wild Horse", "Feral Horse"})
        if name_normalized.startswith("panda"):
            names.update({"Panda", "Giant Panda"})
        scientific_name = animal.get("scientific_name")
        if isinstance(scientific_name, str):
            names.update(part.strip() for part in scientific_name.split(",") if part.strip())
        for alias in names:
            lookup[_normalize(alias)] = animal
            lookup[_normalize(alias).replace(" ", "_")] = animal
    return lookup


ANIMAL_LOOKUP = _load_animals()


def find_animal(name: str) -> dict[str, Any] | None:
    if not name:
        return None
    normalized = _normalize(name)
    if normalized in ANIMAL_LOOKUP:
        return ANIMAL_LOOKUP[normalized]
    canonical_names = {
        _normalize(str(animal.get("name", "")).split("(")[0].strip()): animal
        for animal in ANIMAL_LOOKUP.values()
        if isinstance(animal, dict)
    }
    for canonical_name in sorted(canonical_names, key=len, reverse=True):
        if normalized.endswith(f" {canonical_name}"):
            return canonical_names[canonical_name]

    for alias in (
        "polar bear",
        "rhinoceros",
        "wild boar",
        "great bison",
        "american bison",
        "red fox",
        "asian elephant",
        "african elephant",
        "brown bear",
        "black bear",
    ):
        if normalized.endswith(_normalize(alias)):
            return ANIMAL_LOOKUP.get(_normalize(alias))
    return None


def enrich_detection(name: str, category: str = "other", confidence: float = 0.0) -> dict[str, Any]:
    animal = find_animal(name)
    if animal is None:
        return {
            "commonName": name,
            "scientificName": "",
            "category": category,
            "confidence": round(float(confidence), 1),
            "observedActivity": "",
            "iucnStatus": "",
            "habitatBiome": "",
            "primaryBehaviorSummary": "Local model classification",
            "behaviorKeyPoints": [],
            "ecologicalKnowledgePoints": [],
            "acousticAndMovementSignals": "",
            "conservationInsight": "",
        }

    behaviours = animal.get("behaviours")
    interesting_facts = animal.get("interesting_facts")
    threats = animal.get("threats")
    important_points = animal.get("important_points")
    communication = animal.get("communication")

    return {
        "commonName": name,
        "scientificName": str(animal.get("scientific_name") or ""),
        "category": category,
        "confidence": round(float(confidence), 1),
        "observedActivity": str(animal.get("activity_pattern") or ""),
        "iucnStatus": str(animal.get("conservation_status") or ""),
        "habitatBiome": str(animal.get("habitat") or ""),
        "primaryBehaviorSummary": (
            behaviours[0]
            if isinstance(behaviours, list) and behaviours and isinstance(behaviours[0], str)
            else str(animal.get("type") or "Wildlife species")
        ),
        "behaviorKeyPoints": behaviours[:3] if isinstance(behaviours, list) else [],
        "ecologicalKnowledgePoints": (
            (interesting_facts if isinstance(interesting_facts, list) else [])
            + (important_points if isinstance(important_points, list) else [])
        )[:3],
        "acousticAndMovementSignals": str(communication or ""),
        "conservationInsight": (
            important_points[0]
            if isinstance(important_points, list) and important_points
            else (
                ", ".join(threats)
                if isinstance(threats, list)
                else str(animal.get("danger_level") or "")
            )
        ),
    }
