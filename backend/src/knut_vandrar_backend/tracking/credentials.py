"""Authenticated encryption for the server-held Garmin credential."""

import hmac
from base64 import urlsafe_b64decode

from cryptography.fernet import Fernet, InvalidToken

from knut_vandrar_backend.settings import settings


class GarminCredentialError(RuntimeError):
    """The saved credential cannot be safely used or updated."""


def _key() -> str:
    if settings.garmin_encryption_key is None:
        raise GarminCredentialError("Configure GARMIN_MAPSHARE_ENCRYPTION_KEY.")
    return settings.garmin_encryption_key.get_secret_value()


def encrypt_password(password: str) -> str | None:
    if not password:
        return None
    return Fernet(_key()).encrypt(password.encode()).decode("ascii")


def decrypt_password(ciphertext: str | None) -> str:
    if ciphertext is None:
        return ""
    try:
        return Fernet(_key()).decrypt(ciphertext.encode("ascii")).decode()
    except (InvalidToken, UnicodeError):
        raise GarminCredentialError(
            "Cannot decrypt the saved Garmin credential with GARMIN_MAPSHARE_ENCRYPTION_KEY."
        ) from None


def protect_revision(digest: str) -> str:
    # A separate derived key keeps persisted status markers from verifying password guesses.
    key = hmac.digest(urlsafe_b64decode(_key()), b"Garmin configuration revisions", "sha256")
    return hmac.digest(key, digest.encode("ascii"), "sha256").hex()
