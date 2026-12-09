"""HS256 JWT verification matching apps/web/src/lib/converter-token.ts."""

from dataclasses import dataclass

import jwt


@dataclass(frozen=True)
class ConverterUser:
    """Authenticated user extracted from a short-lived converter JWT."""

    uid: str
    email: str


class ConverterAuthError(Exception):
    """Raised when the converter Bearer JWT is missing, invalid, or expired."""

    def __init__(self, message: str = "Unauthorized converter request.") -> None:
        super().__init__(message)
        self.code = "UNAUTHORIZED"
        self.message = message


def verify_bearer_jwt(authorization: str | None, shared_secret: str) -> ConverterUser:
    """Validate an Authorization: Bearer <jwt> header using HS256 and required claims."""
    if not isinstance(shared_secret, str) or not shared_secret.strip():
        raise ConverterAuthError("Converter authentication is not configured.")

    if not isinstance(authorization, str) or not authorization.strip():
        raise ConverterAuthError("Missing Authorization header.")

    parts = authorization.strip().split(" ", 1)
    if len(parts) != 2 or parts[0].lower() != "bearer":
        raise ConverterAuthError("Authorization header must use Bearer scheme.")

    token = parts[1].strip()
    if not token:
        raise ConverterAuthError("Bearer token is empty.")

    try:
        payload = jwt.decode(
            token,
            shared_secret,
            algorithms=["HS256"],
            options={"require": ["exp", "uid", "email"], "verify_exp": True},
        )
    except jwt.PyJWTError as exc:
        raise ConverterAuthError("Invalid or expired converter token.") from exc

    uid = payload.get("uid")
    email = payload.get("email")
    if (
        not isinstance(uid, str)
        or not uid.strip()
        or not isinstance(email, str)
        or not email.strip()
    ):
        raise ConverterAuthError("Token is missing valid uid or email claims.")

    return ConverterUser(uid=uid.strip(), email=email.strip())
