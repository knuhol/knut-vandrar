"""Credential generation and verification for one configured deployment."""

import hashlib
import hmac
import re
import secrets
from dataclasses import dataclass, field
from enum import StrEnum
from uuid import UUID, uuid4


class Permission(StrEnum):
    READ = "read_hikes"
    DRAFT = "write_draft_hikes"
    PUBLISHED = "write_published_hikes"
    READ_LOCATIONS = "read_locations"
    DRAFT_LOCATIONS = "write_draft_locations"
    PUBLISHED_LOCATIONS = "write_published_locations"


def validate_grants(permissions: list[Permission]) -> None:
    if not permissions:
        raise ValueError("Select at least one read permission.")
    grants = set(permissions)
    if (
        grants & {Permission.DRAFT_LOCATIONS, Permission.PUBLISHED_LOCATIONS}
        and Permission.READ_LOCATIONS not in grants
    ):
        raise ValueError("Read locations is required.")
    if grants & {Permission.DRAFT, Permission.PUBLISHED} and Permission.READ not in grants:
        raise ValueError("Read hikes is required.")
    if len(grants) != len(permissions):
        raise ValueError("Each permission may be selected once.")


@dataclass(frozen=True)
class Deployment:
    environment: str
    key: bytes = field(repr=False)

    def digest(self, purpose: str, data: bytes) -> bytes:
        prefix = f"kv-editorial-v1:{self.environment}:{purpose}:".encode()
        return hmac.digest(self.key, prefix + data, hashlib.sha256)

    @property
    def issuer(self) -> str:
        return self.digest("issuer", b"").hex()


@dataclass(frozen=True)
class Token:
    id: UUID
    secret: str = field(repr=False)

    @classmethod
    def create(cls) -> "Token":
        return cls(uuid4(), secrets.token_urlsafe(32))

    @classmethod
    def parse(cls, raw: str) -> "Token | None":
        match = re.fullmatch(r"kve1\.([a-f0-9]{32})\.([A-Za-z0-9_-]{43})", raw)
        if not match:
            return None

        return cls(UUID(hex=match[1]), match[2])

    def reveal(self) -> str:
        return f"kve1.{self.id.hex}.{self.secret}"

    def verifier(self, deployment: Deployment) -> bytes:
        return deployment.digest("credential", self.id.bytes + self.secret.encode())
