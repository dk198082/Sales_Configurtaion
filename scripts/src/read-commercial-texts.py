"""Read product commercial text from standard or CRM-exported XLSX worksheets.

Uses only the Python standard library. The CRM export includes a metadata
worksheet and prefixes XML element names, which ExcelJS cannot load.
Only product numbers and commercial text are returned; export metadata is ignored.
"""
import json
import re
import sys
import zipfile
from xml.etree import ElementTree as ET


def decode_text(value):
    return re.sub(r"_x([0-9a-fA-F]{4})_", lambda match: chr(int(match[1], 16)), value)


def read_rows(filename):
    matches = []
    with zipfile.ZipFile(filename) as archive:
        shared = []
        if "xl/sharedStrings.xml" in archive.namelist():
            shared = [
                decode_text("".join(node.itertext()))
                for node in ET.fromstring(archive.read("xl/sharedStrings.xml"))
            ]
        for name in archive.namelist():
            if not re.fullmatch(r"xl/worksheets/[^/]+\.xml", name):
                continue
            root = ET.fromstring(archive.read(name))
            rows = root.findall(".//{*}sheetData/{*}row")
            headers = None
            output = []
            for row in rows:
                cells = {}
                for cell in row:
                    address = cell.attrib.get("r", "")
                    column = re.sub(r"\d+", "", address)
                    value_node = cell.find("{*}v")
                    raw = value_node.text or "" if value_node is not None else "".join(
                        node.text or "" for node in cell.findall(".//{*}t")
                    )
                    cells[column] = shared[int(raw)] if cell.attrib.get("t") == "s" else decode_text(raw)
                if headers is None:
                    labels = {value.strip(): column for column, value in cells.items()}
                    if "Product Number" in labels and "TO Commercial Text" in labels:
                        headers = labels
                    continue
                number = cells.get(headers["Product Number"], "").strip()
                text = cells.get(headers["TO Commercial Text"], "")
                if not number:
                    if text.strip():
                        raise ValueError("A commercial-text row has no Product Number")
                    continue
                output.append({"itemNumber": number, "text": text})
            if headers is not None:
                matches.append(output)
    if len(matches) != 1:
        raise ValueError("Expected exactly one worksheet with Product Number and TO Commercial Text headers")
    return matches[0]


if __name__ == "__main__":
    json.dump(read_rows(sys.argv[1]), sys.stdout, ensure_ascii=False)
