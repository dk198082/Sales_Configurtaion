import importlib.util
from pathlib import Path
import tempfile
import unittest
import zipfile
from xml.sax.saxutils import escape

spec = importlib.util.spec_from_file_location("commercial", Path(__file__).parents[1] / "src/read-commercial-texts.py")
commercial = importlib.util.module_from_spec(spec)
spec.loader.exec_module(commercial)
NS = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"


def worksheet(rows):
    content = []
    for index, row in enumerate(rows, start=1):
        cells = "".join(
            f'<x:c r="{column}{index}" t="inlineStr"><x:is><x:t xml:space="preserve">{escape(value)}</x:t></x:is></x:c>'
            for column, value in row.items()
        )
        content.append(f'<x:row r="{index}">{cells}</x:row>')
    return f'<x:worksheet xmlns:x="{NS}"><x:sheetData>{"".join(content)}</x:sheetData></x:worksheet>'


class WorkbookTests(unittest.TestCase):
    def read(self, files):
        with tempfile.TemporaryDirectory() as directory:
            filename = Path(directory) / "texts.xlsx"
            with zipfile.ZipFile(filename, "w") as archive:
                for name, content in files.items():
                    archive.writestr(name, content)
            return commercial.read_rows(filename)

    def test_prefixed_xml_skips_metadata_and_preserves_numbers_and_paragraphs(self):
        text = " First paragraph & <text>\n\nSecond paragraph — specifications\n"
        rows = [{"D": "Product Number", "E": "TO Commercial Text"}, {"D": "00123456", "E": text}, {"D": "01000000", "E": ""}]
        result = self.read({
            "xl/worksheets/sheet.xml": worksheet([{"A": "Export metadata"}]),
            "xl/worksheets/sheet2.xml": worksheet(rows),
        })
        self.assertEqual(result, [{"itemNumber": "00123456", "text": text}, {"itemNumber": "01000000", "text": ""}])

    def test_missing_headers_and_ambiguous_sheets_fail_explicitly(self):
        sheet = worksheet([{"D": "Product Number", "E": "TO Commercial Text"}])
        for files in [
            {"xl/worksheets/sheet.xml": worksheet([{"A": "Wrong headings"}])},
            {"xl/worksheets/sheet.xml": sheet, "xl/worksheets/sheet2.xml": sheet},
        ]:
            with self.assertRaises(ValueError):
                self.read(files)

    def test_text_without_a_product_number_fails(self):
        with self.assertRaises(ValueError):
            self.read({"xl/worksheets/sheet.xml": worksheet([
                {"D": "Product Number", "E": "TO Commercial Text"}, {"E": "Unassigned text"},
            ])})

    def test_shared_strings_and_excel_escaped_characters(self):
        sheet = f'<worksheet xmlns="{NS}"><sheetData><row r="1"><c r="D1" t="s"><v>0</v></c><c r="E1" t="s"><v>1</v></c></row><row r="2"><c r="D2" t="s"><v>2</v></c><c r="E2" t="s"><v>3</v></c></row></sheetData></worksheet>'
        shared = f'<sst xmlns="{NS}"><si><t>Product Number</t></si><si><t>TO Commercial Text</t></si><si><t>00123456</t></si><si><t>First_x000A_Second</t></si></sst>'
        self.assertEqual(self.read({"xl/worksheets/sheet.xml": sheet, "xl/sharedStrings.xml": shared}),
                         [{"itemNumber": "00123456", "text": "First\nSecond"}])


if __name__ == "__main__":
    unittest.main()
