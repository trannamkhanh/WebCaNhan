"""Isolated subprocess entrypoint for pdf2docx so memory and hangs are strictly bounded."""

from pathlib import Path
import sys

from pdf2docx import Converter


def main(argv: list[str]) -> int:
    if len(argv) != 3:
        sys.stderr.write("Usage: python -m app.pdf2docx_worker <input.pdf> <output.docx>\n")
        return 2

    input_path = Path(argv[1])
    output_path = Path(argv[2])

    converter: Converter | None = None
    try:
        converter = Converter(str(input_path))
        converter.convert(str(output_path), multi_processing=False)
    except Exception as exc:  # pragma: no cover - surfaced via non-zero exit code
        sys.stderr.write(f"pdf2docx error: {exc}\n")
        return 1
    finally:
        if converter is not None:
            try:
                converter.close()
            except Exception:
                pass

    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
