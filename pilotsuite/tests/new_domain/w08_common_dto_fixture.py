"""Synthetic test fixture loader only; not a production module."""
import json
from pathlib import Path

COMMON_ZONE_DTO = json.loads(
    Path(__file__).with_name("w08_common_dto_fixture.json").read_text(encoding="utf-8")
)
