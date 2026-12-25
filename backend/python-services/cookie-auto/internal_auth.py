"""Dependency-free authentication helpers for the private HTTP boundary."""

from __future__ import annotations

import hmac


def is_internal_request_authorized(provided: str | None, expected: str) -> bool:
    """Compare internal tokens in constant time and reject missing values."""
    return bool(expected and provided and hmac.compare_digest(provided, expected))
