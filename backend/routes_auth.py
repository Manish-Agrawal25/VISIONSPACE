from fastapi import APIRouter, Depends, Header
from pydantic import BaseModel

import services
from db import get_db

router = APIRouter(prefix="/api/auth", tags=["auth"])


class Register(BaseModel):
    email: str
    name: str
    password: str


class Login(BaseModel):
    email: str
    password: str


class Profile(BaseModel):
    name: str


def bearer_token(authorization: str | None) -> str | None:
    if authorization and authorization.lower().startswith("bearer "):
        return authorization[7:].strip() or None
    return None


def current_user(authorization: str | None = Header(default=None), conn=Depends(get_db)) -> dict:
    token = bearer_token(authorization)
    user = services.user_from_token(conn, token) if token else None
    if not user:
        raise services.ApiError(401, "Please log in")
    return user


@router.post("/register")
def register(body: Register, conn=Depends(get_db)):
    user = services.create_user(conn, body.email, body.name, body.password)
    return {"token": services.create_session(conn, user["id"]), "user": user}


@router.post("/login")
def login(body: Login, conn=Depends(get_db)):
    user = services.authenticate(conn, body.email, body.password)
    return {"token": services.create_session(conn, user["id"]), "user": user}


@router.post("/logout")
def logout(authorization: str | None = Header(default=None), conn=Depends(get_db)):
    token = bearer_token(authorization)
    if token:
        services.end_session(conn, token)
    return {"ok": True}


@router.get("/me")
def me(user=Depends(current_user), conn=Depends(get_db)):
    return {"user": user, "stats": services.user_stats(conn, user["id"])}


@router.patch("/me")
def update_me(body: Profile, user=Depends(current_user), conn=Depends(get_db)):
    return {"user": services.rename_user(conn, user["id"], body.name)}
