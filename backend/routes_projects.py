from fastapi import APIRouter, Depends
from pydantic import BaseModel

import services
from db import get_db
from routes_auth import current_user

router = APIRouter(prefix="/api/projects", tags=["projects"])


class ProjectCreate(BaseModel):
    name: str
    data: dict
    thumbnail: str | None = None


class ProjectUpdate(BaseModel):
    name: str | None = None
    data: dict | None = None
    thumbnail: str | None = None


@router.get("")
def list_projects(user=Depends(current_user), conn=Depends(get_db)):
    return services.list_projects(conn, user["id"])


@router.post("")
def create_project(body: ProjectCreate, user=Depends(current_user), conn=Depends(get_db)):
    return services.create_project(conn, user["id"], body.name, body.data, body.thumbnail)


@router.get("/{project_id}")
def get_project(project_id: int, user=Depends(current_user), conn=Depends(get_db)):
    return services.get_project(conn, user["id"], project_id)


@router.put("/{project_id}")
def update_project(project_id: int, body: ProjectUpdate, user=Depends(current_user), conn=Depends(get_db)):
    return services.update_project(conn, user["id"], project_id, body.name, body.data, body.thumbnail)


@router.post("/{project_id}/duplicate")
def duplicate_project(project_id: int, user=Depends(current_user), conn=Depends(get_db)):
    return services.duplicate_project(conn, user["id"], project_id)


@router.delete("/{project_id}")
def delete_project(project_id: int, user=Depends(current_user), conn=Depends(get_db)):
    services.delete_project(conn, user["id"], project_id)
    return {"ok": True}
