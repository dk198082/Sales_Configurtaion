---
name: Commercial workbook compatibility
description: Why commercial text exports need namespace-independent worksheet discovery rather than ExcelJS's workbook loader.
---

Discover commercial-text data by the Product Number and TO Commercial Text headers, not worksheet filename or ZIP ordering. Use the namespace-independent reader for exports ExcelJS cannot load.

**Why:** The supplied CRM export used a prefixed workbook XML root; ExcelJS 4.4 failed reading workbook sheets. The first worksheet in the archive was hidden export metadata, while the visible data sheet came second. Python's standard XML and ZIP libraries read it without extra dependencies.

**How to apply:** Reuse the existing import reader for future commercial-text exports. Preserve item numbers as strings and commercial paragraphs verbatim; keep only product number and text, not export metadata.
