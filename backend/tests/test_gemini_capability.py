from types import SimpleNamespace

from app.services.highlight_detection.gemini_provider import _metadata_supports_images


def test_gemini_generate_content_model_uses_real_model_metadata_fields():
    metadata = SimpleNamespace(
        name="models/gemini-2.5-flash",
        description="Fast multimodal model",
        supported_actions=["generateContent"],
    )

    assert _metadata_supports_images(metadata, "gemini-2.5-flash") is True


def test_gemini_model_without_generate_content_is_not_accepted_for_images():
    metadata = SimpleNamespace(
        name="models/gemini-embedding-001",
        description="Text embedding model",
        supported_actions=["embedContent"],
    )

    assert _metadata_supports_images(metadata, "gemini-embedding-001") is False
