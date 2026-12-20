"""Readers: every format yields (table name, header, rows of text). A new format is one reader.

Values arrive as text (None when empty) so that one profiler serves every format. Each reader
raises UnreadableError with a reason the uploader can act on. PARSERS say which text fits each
column type; the profile (hub.describe) and the Parquet copy (hub.parquet) both follow them.
"""

import codecs
import csv
import math
import re
import zipfile
from collections.abc import Callable, Iterator
from datetime import date, datetime
from pathlib import Path
from typing import Literal
from xml.etree import ElementTree

from python_calamine import CalamineError, CalamineWorkbook, SheetTypeEnum

Row = list[str | None]
csv.field_size_limit(64 * 1024**2)  # one cell; WKT shapes pass the default 128 KB
Table = tuple[str, Row, Iterator[Row]]
FieldType = Literal["integer", "number", "date", "string"]

MAX_COLUMNS = 2_000
MAX_UNZIPPED = 2 * 1024**3  # a zip's declared size; larger is refused as a likely zip bomb
MAX_DOCUMENT = 20 * 1024**2  # a Word document's text, parsed whole (5-10 times that in memory)
WORD = "{http://schemas.openxmlformats.org/wordprocessingml/2006/main}"


class UnreadableError(ValueError):
    """The file cannot be read as its type; the message says why."""


def _text(value: object) -> str | None:
    if isinstance(value, float) and value.is_integer():
        value = int(value)  # Excel stores every number as a float: 3.0 is the integer 3
    if value is None or value == "":
        return None
    if isinstance(value, datetime) and value.time() == datetime.min.time():
        return value.date().isoformat()
    if isinstance(value, date):
        return value.isoformat()
    return str(value).replace("\0", "").strip() or None  # PostgreSQL JSON holds no NUL


def _code(value: str) -> bool:
    """A leading + or zeros, or more digits than a 64-bit integer holds: an identifier (a phone
    number, a plot code), kept as text."""
    return re.fullmatch(r"\+\d+|-?(0\d+|\d{19,})(\.\d*)?", value) is not None


def _number(value: str) -> float | None:
    if _code(value):
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return number if math.isfinite(number) else None


def _date(value: str) -> date | None:
    try:
        return date.fromisoformat(value)
    except ValueError:
        return None


PARSERS: list[tuple[FieldType, Callable[[str], object | None]]] = [
    ("integer", lambda v: int(v) if re.fullmatch(r"-?\d+", v) and not _code(v) else None),
    ("number", _number),
    ("date", _date),
]


def _trimmed(rows: Iterator[Row]) -> Iterator[Row]:
    """Without empty cells at the end of a row or empty rows at the end of the table, which
    formatted but empty spreadsheet cells leave."""
    blank: list[Row] = []
    for row in rows:
        while row and row[-1] is None:
            row.pop()
        if len(row) > MAX_COLUMNS:
            raise UnreadableError(f"the table has more than {MAX_COLUMNS:,} columns")
        blank.append(row)
        if row:
            yield from blank
            blank = []


def _table(name: str, rows: Iterator[Row]) -> Table:
    """The first row is the header."""
    rows = _trimmed(rows)
    header = next(rows, None)
    return name, header or [], rows


def _rows(reader: Iterator[list[str]]) -> Iterator[Row]:
    try:
        for row in reader:
            yield [_text(v) for v in row]
    except csv.Error as error:  # read lazily, so caught here rather than where it is opened
        raise UnreadableError(
            f"the CSV cannot be read ({error}); look for a stray quote"
        ) from error


def _csv(path: Path) -> Iterator[Table]:
    raw = path.read_bytes()[:1_000_000]
    for encoding in ("utf-8-sig", "cp1252"):
        try:
            codecs.getincrementaldecoder(encoding)().decode(raw, final=False)  # may cut a char
            break
        except UnicodeDecodeError:
            continue
    else:
        raise UnreadableError("the text is neither UTF-8 nor Windows-1252; save it as UTF-8 CSV")
    try:
        dialect = csv.Sniffer().sniff(raw[:65536].decode(encoding, "ignore"), ",;\t|")
    except csv.Error:
        dialect = csv.excel
    with path.open(encoding=encoding, errors="replace", newline="") as handle:
        yield _table(path.stem, _rows(csv.reader(handle, dialect, strict=True)))


def _zip_problem(archive: zipfile.ZipFile) -> str | None:
    if any(n.endswith("vbaProject.bin") or "/macrosheets/" in n for n in archive.namelist()):
        return "files with macros are refused; save without macros"
    if sum(info.file_size for info in archive.infolist()) > MAX_UNZIPPED:
        return "the file unpacks to more than 2 GB"
    return None


def _unzip(path: Path) -> zipfile.ZipFile:
    try:
        archive = zipfile.ZipFile(path)
    except zipfile.BadZipFile as error:
        raise UnreadableError("the file is damaged or not really this type") from error
    if problem := _zip_problem(archive):
        archive.close()
        raise UnreadableError(problem)
    return archive


def _xlsx(path: Path) -> Iterator[Table]:
    """Every worksheet, read by calamine (no XML entity expansion); chart sheets hold no table."""
    _unzip(path).close()
    try:
        with path.open("rb") as handle, CalamineWorkbook.from_filelike(handle) as book:
            sheets = [s.name for s in book.sheets_metadata if s.typ == SheetTypeEnum.WorkSheet]
            for name in sheets:
                rows = ([_text(v) for v in row] for row in book.get_sheet_by_name(name).iter_rows())
                yield _table(name, rows)
    except CalamineError as error:
        raise UnreadableError("this is not an Excel workbook") from error


def _docx(path: Path) -> Iterator[Table]:
    """Word tables; a document without tables (a protocol, a README) has none to profile."""
    with _unzip(path) as archive:
        try:
            if archive.getinfo("word/document.xml").file_size > MAX_DOCUMENT:
                raise UnreadableError("the document's text is over 20 MB")
            root = ElementTree.fromstring(archive.read("word/document.xml"))  # noqa: S314  # expat 2.4+ caps entity expansion
        except (KeyError, ElementTree.ParseError) as error:
            raise UnreadableError("this is not a Word document") from error
    for number, table in enumerate(root.iter(f"{WORD}tbl"), start=1):
        rows = [_cells(row) for row in table.findall(f"{WORD}tr")]
        yield _table(f"Table {number}", iter(rows))


def _cells(row: ElementTree.Element) -> Row:
    """A row's own cells (a nested table is a table of its own), each repeated over the columns
    it spans, so a merged header cell does not shift the columns after it."""
    cells: Row = []
    for cell in row.findall(f"{WORD}tc"):
        text = "".join(t.text or "" for p in cell.findall(f"{WORD}p") for t in p.iter(f"{WORD}t"))
        span = cell.find(f"{WORD}tcPr/{WORD}gridSpan")
        count = "1" if span is None else span.get(f"{WORD}val", "1")
        valid = re.fullmatch(r"[1-9][0-9]?", count)  # Word tables have at most 63 columns
        cells += [_text(text)] * (min(int(count), 63) if valid else 1)
    return cells


READERS: dict[str, Callable[[Path], Iterator[Table]]] = {
    "csv": _csv,
    "xlsx": _xlsx,
    "docx": _docx,
    # ponytail: legacy .xls is stored but not read; add xlrd if people upload many.
}
