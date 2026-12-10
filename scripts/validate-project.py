#!/usr/bin/env python3
"""Validate the portal's public JSON and PWA asset references."""
import json
import re
import sys
from pathlib import Path
from urllib.parse import urlparse

ROOT = Path(__file__).resolve().parent.parent


def fail(message):
    print(f"ERROR: {message}", file=sys.stderr)
    return False


def valid_url(value):
    try:
        parsed = urlparse(value)
        return parsed.scheme in ("http", "https") and bool(parsed.netloc)
    except (TypeError, ValueError):
        return False


def valid_contact(value):
    if not isinstance(value, str):
        return False
    compact = re.sub(r"[\s()/+\-.]", "", value)
    return bool(re.fullmatch(r"\d{8,15}", compact)) or valid_url(value)


def validate_directory(data):
    valid = True
    services = data.get("services")
    transport = data.get("transport")
    if not isinstance(services, dict) or not isinstance(transport, list):
        return fail("data.json must contain a services object and transport array")

    for category, items in services.items():
        if not isinstance(items, list):
            valid = fail(f"services.{category} must be an array") and valid
            continue
        for index, item in enumerate(items):
            name = item.get("name") if isinstance(item, dict) else None
            if not isinstance(name, str) or not name.strip():
                valid = fail(f"services.{category}[{index}] has no name") and valid
                continue
            if not isinstance(item, dict):
                valid = fail(f"services.{category}[{index}] must be an object") and valid
                continue
            contact = item.get("phone") or item.get("link") or item.get("website") or item.get("rating_contact") or item.get("map_url")
            if not contact and "الرقم غير متوفر" not in str(item.get("note", "")):
                valid = fail(f"{name}: missing phone, link, website or documented unavailable number") and valid
            for field in ("link", "website", "rating_contact", "map_url"):
                value = item.get(field)
                if value and not isinstance(value, str):
                    valid = fail(f"{name}: {field} must be a string") and valid
                elif isinstance(value, str) and value:
                    is_valid = valid_contact(value) if field == "rating_contact" else valid_url(value)
                    if not is_valid:
                        valid = fail(f"{name}: invalid {field}") and valid

    for group_index, group in enumerate(transport):
        if not isinstance(group, dict) or not isinstance(group.get("items"), list):
            valid = fail(f"transport[{group_index}] must have an items array") and valid
            continue
        for index, item in enumerate(group["items"]):
            name = item.get("name") if isinstance(item, dict) else None
            if not isinstance(name, str) or not name.strip():
                valid = fail(f"transport[{group_index}].items[{index}] has no name") and valid
    return valid


def validate_json(path):
    try:
        with path.open("r", encoding="utf-8") as handle:
            return json.load(handle)
    except json.JSONDecodeError as exc:
        fail(f"{path.name}: invalid JSON at line {exc.lineno}, column {exc.colno}")
        return None


def validate_manifest(manifest):
    valid = True
    if not isinstance(manifest, dict):
        return fail("manifest.json must be a JSON object")
    if not manifest.get("name") or not manifest.get("start_url") or not manifest.get("icons"):
        valid = fail("manifest.json requires name, start_url and icons")
    for icon in manifest.get("icons") or []:
        source = icon.get("src") if isinstance(icon, dict) else None
        if source:
            icon_path = ROOT / source.lstrip("./")
            if not icon_path.exists():
                valid = fail(f"manifest icon not found: {source}")
    return valid


def main():
    valid = True
    data = validate_json(ROOT / "data.json")
    if data is not None:
        valid = validate_directory(data) and valid

    for filename in ("ratings.json", "rates.json"):
        payload = validate_json(ROOT / filename)
        if payload is None:
            valid = False
        elif not isinstance(payload, dict):
            valid = fail(f"{filename} must be a JSON object") and valid

    manifest = validate_json(ROOT / "manifest.json")
    if manifest is not None:
        valid = validate_manifest(manifest) and valid

    if not valid:
        return 1
    print("project data validation OK")
    return 0


if __name__ == "__main__":
    sys.exit(main())
