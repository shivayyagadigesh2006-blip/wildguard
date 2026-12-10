from __future__ import annotations

import json
import re
from typing import Any

from backend.mongo_store import CATALOG_FILE, GUIDE_FILE


_STOP_WORDS = {
    "a", "about", "an", "and", "are", "can", "do", "does", "for", "give",
    "how", "i", "in", "is", "it", "its", "me", "of", "on", "or", "please",
    "live", "lives", "tell", "the", "their", "them", "they", "this", "to", "what", "when",
    "where", "which", "who", "why", "with", "would",
}

_QUESTION_FIELDS = {
    "habitat": {"habitat", "biome", "region", "range", "where"},
    "diet": {"diet", "food", "eat", "eats", "prey", "feed", "feeds"},
    "conservation": {
        "conservation", "status", "iucn", "endangered", "threat", "threats",
        "population",
    },
    "behavior": {
        "behavior", "behaviour", "activity", "active", "communication",
        "social", "reproduction", "fact", "facts",
    },
    "safety": {
        "safe", "safety", "danger", "dangerous", "encounter", "approach",
        "attacked", "attack", "charged", "charge",
    },
    "size": {"size", "large", "big", "small", "weight", "mass", "height"},
    "lifespan": {"lifespan", "long"},
}

_FIELD_GROUPS = {
    "habitat": {"habitat", "biome", "region", "geographicrange"},
    "diet": {"diet", "dietguild"},
    "conservation": {
        "conservationstatus", "iucnlabel", "iucncode", "populationtrend",
        "threats",
    },
    "behavior": {
        "activitypattern", "behaviours", "behavior", "communication",
        "socialstructure", "reproduction", "interestingfacts", "fieldsummary",
        "acousticandbehaviortrait",
    },
    "safety": {
        "dangerlevel", "encounterdo", "encounterdont", "ifattacked", "ifcharged",
    },
    "size": {"physical", "typicalmass", "weight", "height", "length"},
    "lifespan": {"lifespanwild", "lifespanyears"},
}


def _normalize(value: str) -> str:
    return " ".join(re.sub(r"[^a-z0-9]+", " ", value.lower()).split())


def _tokens(value: str) -> set[str]:
    return {
        token
        for token in _normalize(value).split()
        if token not in _STOP_WORDS and len(token) > 1
    }


def _display_label(label: str) -> str:
    spaced = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", " ", label).replace("_", " ")
    return spaced.strip().title()


def _record_names(record: dict[str, Any]) -> set[str]:
    names = set()
    for key in ("commonName", "scientificName", "name", "scientific_name"):
        value = record.get(key)
        if isinstance(value, str) and value.strip():
            names.add(_normalize(value))
    return names


def _matches_species(record: dict[str, Any], requested_name: str) -> bool:
    target = _normalize(requested_name)
    if not target:
        return False
    return any(target == candidate for candidate in _record_names(record))


def _flatten_facts(
    value: Any,
    source: str,
    label: str = "",
) -> list[dict[str, str]]:
    facts: list[dict[str, str]] = []
    if isinstance(value, dict):
        for key, child in value.items():
            if key in {"id", "_id", "photoId", "thumbnailUrl", "dataSource"}:
                continue
            child_label = f"{label} {key}" if label else key
            facts.extend(_flatten_facts(child, source, child_label))
    elif isinstance(value, list):
        values = [str(item).strip() for item in value if isinstance(item, (str, int, float))]
        if values:
            facts.append(
                {"label": label, "text": "; ".join(values), "source": source}
            )
    elif isinstance(value, (str, int, float)) and str(value).strip():
        facts.append({"label": label, "text": str(value).strip(), "source": source})
    return facts


def load_local_knowledge() -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    catalog = json.loads(CATALOG_FILE.read_text(encoding="utf-8"))
    guide = json.loads(GUIDE_FILE.read_text(encoding="utf-8"))
    animals = guide.get("animals", []) if isinstance(guide, dict) else []
    return (
        catalog if isinstance(catalog, list) else [],
        animals if isinstance(animals, list) else [],
    )


def answer_species_question(
    animal_name: str,
    question: str,
    species_records: list[dict[str, Any]],
    guide_records: list[dict[str, Any]],
) -> dict[str, Any] | None:
    matching_species = [
        record for record in species_records if _matches_species(record, animal_name)
    ]
    matching_guide = [
        record for record in guide_records if _matches_species(record, animal_name)
    ]
    if not matching_species and not matching_guide:
        return None

    facts: list[dict[str, str]] = []
    for record in matching_species:
        facts.extend(_flatten_facts(record, "Species catalog"))
    for record in matching_guide:
        facts.extend(_flatten_facts(record, "Wildlife field guide"))

    question_tokens = _tokens(question)
    raw_question_tokens = set(_normalize(question).split())
    question_groups = {
        group
        for group, triggers in _QUESTION_FIELDS.items()
        if raw_question_tokens.intersection(triggers)
    }

    ranked: list[tuple[int, int, dict[str, str]]] = []
    for index, fact in enumerate(facts):
        label = _normalize(fact["label"]).replace(" ", "")
        content_tokens = _tokens(f"{fact['label']} {fact['text']}")
        score = len(question_tokens.intersection(content_tokens))
        if any(label in _FIELD_GROUPS[group] for group in question_groups):
            score += 3
        if score:
            ranked.append((score, -index, fact))

    if ranked:
        ranked.sort(reverse=True, key=lambda item: (item[0], item[1]))
        selected = [item[2] for item in ranked[:4]]
    else:
        selected = [
            fact
            for fact in facts
            if _normalize(fact["label"]).replace(" ", "")
            in {"fieldsummary", "habitat", "diet", "conservationstatus"}
        ][:4]

    if not selected:
        return {
            "answer": (
                "I couldn't find a relevant fact for that question in the available "
                "species records."
            ),
            "facts": [],
            "sources": [],
        }

    answer = " ".join(
        f"{_display_label(fact['label'])}: {fact['text']}"
        for fact in selected
    )
    sources = list(dict.fromkeys(fact["source"] for fact in selected))
    return {
        "answer": answer,
        "facts": selected,
        "sources": sources,
    }
