"""Research/test entry point for the one canonical pure civil-hour projection."""
from pathlib import Path
from runpy import run_path

project_presence_civil_hours=run_path(str(Path(__file__).resolve().parents[1]/
    "custom_components/pilotsuite_single_action/presence_civil_hours.py"))["project_presence_civil_hours"]
