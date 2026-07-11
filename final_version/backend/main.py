from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from routes.upload import router as upload_router
from routes.jobs import router as jobs_router
from routes.histogram import router as histogram_router
from routes.steps import router as steps_router

app = FastAPI(title="HPC Efficiency Dashboard")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(upload_router, prefix="/api")
app.include_router(jobs_router, prefix="/api")
app.include_router(histogram_router, prefix="/api")
app.include_router(steps_router, prefix="/api")

app.mount("/", StaticFiles(directory="../frontend", html=True), name="static")