import os
from openpyxl import load_workbook
from watcher import watch_text_to_excel as w


def test_write_excel_creates_file_and_appends(tmp_path):
    excel_path = tmp_path / "out.xlsx"
    rows = [["2026-07-04 10:00:00", 5.3], ["2026-07-04 10:01:00", 6.2]]

    appended = w.write_excel(rows, str(excel_path))

    assert appended == 2
    assert excel_path.exists()

    wb = load_workbook(str(excel_path))
    ws = wb[w.SHEET_NAME]
    assert ws.cell(row=1, column=1).value == "timestamp"
    assert ws.cell(row=2, column=2).value == 5.3
    assert ws.cell(row=3, column=2).value == 6.2


def test_write_excel_skips_duplicate_timestamps(tmp_path):
    excel_path = tmp_path / "out.xlsx"
    rows = [["2026-07-04 10:00:00", 5.3]]
    w.write_excel(rows, str(excel_path))

    # Same timestamp again should not be appended
    appended_again = w.write_excel(rows, str(excel_path))
    assert appended_again == 0


def test_write_excel_removes_lock_file_after_write(tmp_path):
    excel_path = tmp_path / "out.xlsx"
    rows = [["2026-07-04 10:00:00", 5.3]]

    w.write_excel(rows, str(excel_path))

    lock_path = str(excel_path) + ".lock"
    assert not os.path.exists(lock_path)


def test_write_excel_leaves_no_temp_files_behind(tmp_path):
    excel_path = tmp_path / "out.xlsx"
    rows = [["2026-07-04 10:00:00", 5.3]]

    w.write_excel(rows, str(excel_path))

    leftover_tmp = [f for f in os.listdir(tmp_path) if f != "out.xlsx"]
    assert leftover_tmp == []


def test_load_workbook_safely_zero_retries(tmp_path):
    import pytest
    excel_path = tmp_path / "nonexistent.xlsx"
    with pytest.raises(ValueError, match="Number of retries must be greater than 0"):
        w._load_workbook_safely(str(excel_path), retries=0)