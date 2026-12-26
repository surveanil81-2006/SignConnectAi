"""
Application entry point for the SignConnect AI Flask backend.

Provides REST API routes for MediaPipe hand landmark detection and serves the
frontend files for convenient local testing on http://127.0.0.1:5001.
"""

import sys
from pathlib import Path

# Ensure the project root is importable regardless of the working directory
PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(PROJECT_ROOT))

from flask import Flask, jsonify, request, send_from_directory
from flask_cors import CORS
from werkzeug.routing import BaseConverter

from backend.config import Config
from backend.database.db import DatabaseConnectionError, get_database_health_details
from backend.routes.auth_routes import auth_bp
from backend.routes.sign_routes import sign_bp
from backend.routes.user_routes import user_bp


class FrontendAssetConverter(BaseConverter):
    """Match frontend asset paths while excluding all /api/* routes."""

    regex = r"(?!api(?:/|$)).+"


def create_app():
    """Create and configure the Flask application instance."""
    app = Flask(__name__)
    app.config.from_object(Config)
    app.url_map.strict_slashes = False
    app.url_map.converters["frontend_path"] = FrontendAssetConverter

    # Allow local dev origins, configured CORS_ORIGINS, plus the deployed Netlify origin
    allowed_origins = [
        r"^https?://127\.0\.0\.1(:\d+)?$",
        r"^https?://localhost(:\d+)?$",
        "https://signconnect-ai-app.netlify.app",
    ] + list(Config.CORS_ORIGINS)
    CORS(
        app,
        resources={
            r"/api/*": {
                "origins": allowed_origins,
                "methods": ["GET", "POST", "PUT", "DELETE", "OPTIONS"],
                "allow_headers": ["Content-Type", "Authorization"],
            }
        },
    )

    @app.after_request
    def add_security_headers(response):
        """Attach baseline HTTP security headers to all responses."""
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "SAMEORIGIN")
        response.headers.setdefault("Referrer-Policy", "strict-origin-when-cross-origin")
        return response

    # Register API blueprints (no duplicate prefixes)
    app.register_blueprint(sign_bp)
    app.register_blueprint(auth_bp)
    app.register_blueprint(user_bp)

    @app.route("/api/health", methods=["GET"])
    def api_health():
        """General backend health check endpoint."""
        return jsonify({"success": True, "service": "SignConnect AI Backend"}), 200

    @app.route("/api/health/db", methods=["GET"])
    def api_db_health():
        """Read-only MySQL database health check (never exposes passwords or secrets)."""
        try:
            details = get_database_health_details()
            ready = bool(
                details.get("connected")
                and details.get("database_exists")
                and details.get("users_table_exists")
            )
            status_code = 200 if ready else 503
            return jsonify({"success": ready, **details}), status_code
        except DatabaseConnectionError as exc:
            return (
                jsonify(
                    {
                        "success": False,
                        "connected": False,
                        "env_file_found": Config.ENV_FILE_FOUND,
                        "db_password_configured": Config.DB_PASSWORD_CONFIGURED,
                        "placeholder_detected": Config.DB_USES_PLACEHOLDER_PASSWORD,
                        "host": Config.DB_HOST,
                        "port": Config.DB_PORT,
                        "database": Config.DB_NAME,
                        "error_category": getattr(exc, "error_category", "mysql_error"),
                        "error": str(exc),
                    }
                ),
                503,
            )

    @app.errorhandler(404)
    def handle_not_found(_error):
        """Return JSON 404 for unknown /api/* routes."""
        if request.path.startswith("/api"):
            return (
                jsonify(
                    {
                        "success": False,
                        "status": "error",
                        "message": "API endpoint not found.",
                    }
                ),
                404,
            )
        return send_from_directory(str(Config.FRONTEND_DIR), "index.html"), 404

    @app.errorhandler(405)
    def handle_method_not_allowed(_error):
        """Return JSON 405 for unsupported HTTP methods on /api/* routes."""
        if request.path.startswith("/api"):
            return (
                jsonify(
                    {
                        "success": False,
                        "status": "error",
                        "message": f"Method {request.method} is not allowed for {request.path}.",
                    }
                ),
                405,
            )
        return jsonify({"success": False, "message": "Method not allowed."}), 405

    @app.errorhandler(413)
    def payload_too_large(_error):
        """Return clear JSON when an uploaded frame exceeds MAX_CONTENT_LENGTH."""
        return (
            jsonify(
                {
                    "success": False,
                    "status": "error",
                    "error": "Uploaded image frame exceeds the 5 MB limit.",
                }
            ),
            413,
        )

    @app.errorhandler(500)
    def handle_internal_error(_error):
        """Return clean JSON 500 on unexpected server errors for /api/* routes."""
        if request.path.startswith("/api"):
            return (
                jsonify(
                    {
                        "success": False,
                        "status": "error",
                        "error": "Internal backend error occurred.",
                    }
                ),
                500,
            )
        return send_from_directory(str(Config.FRONTEND_DIR), "index.html"), 500

    # Serve frontend static pages (never intercepts /api/* paths)
    frontend_dir = str(Config.FRONTEND_DIR)

    @app.route("/", methods=["GET"])
    def serve_index():
        """Serve the SignConnect AI homepage."""
        return send_from_directory(frontend_dir, "index.html")

    @app.route("/<frontend_path:asset_path>", methods=["GET"])
    def serve_frontend_asset(asset_path):
        """Serve frontend HTML, CSS, JS, and media files."""
        return send_from_directory(frontend_dir, asset_path)

    return app


app = create_app()


if __name__ == "__main__":
    app.run(host=Config.HOST, port=Config.PORT, debug=Config.DEBUG)
