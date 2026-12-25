from internal_auth import is_internal_request_authorized


def test_internal_token_requires_both_values() -> None:
    assert not is_internal_request_authorized(None, "secret")
    assert not is_internal_request_authorized("secret", "")


def test_internal_token_uses_exact_comparison() -> None:
    assert is_internal_request_authorized("a" * 32, "a" * 32)
    assert not is_internal_request_authorized("a" * 31 + "b", "a" * 32)
