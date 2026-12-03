"""Baseline placeholder for the activity module."""

from kendal.contract import module_result


def run(context):
    return module_result(diagnostics={"status": "missing_input", "reason": "MODULE_STUB"})
