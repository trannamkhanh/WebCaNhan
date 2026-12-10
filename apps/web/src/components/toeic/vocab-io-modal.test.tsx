import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ParsedCustomVocabDraft } from "@/lib/toeic/vocab-io";
import type { VocabWord } from "@/types/domain";
import { VocabIoModal } from "./vocab-io-modal";

const CUSTOM_WORDS: VocabWord[] = [
  {
    id: "cv-1",
    word: "onboarding",
    ipa: "/ˈɑːn.bɔːr.dɪŋ/",
    pos: "n.",
    meaningVi: "hội nhập nhân viên mới",
    exampleEn: "Review the onboarding guide.",
    exampleVi: "Xem lại hướng dẫn hội nhập.",
    tier: 600,
    topic: "Nhân sự",
    isCustom: true,
  },
];

const ACTIVE_POOL_WORDS: VocabWord[] = [
  {
    id: "v450-01",
    word: "schedule",
    ipa: "/ˈskedʒ.uːl/",
    pos: "n.",
    meaningVi: "lịch trình, thời gian biểu",
    exampleEn: "Check the schedule.",
    exampleVi: "Kiểm tra lịch trình.",
    tier: 450,
    topic: "Lịch trình",
  },
];

const ALL_WORDS: VocabWord[] = [...ACTIVE_POOL_WORDS, ...CUSTOM_WORDS];

describe("VocabIoModal", () => {
  const originalCreateObjectURL = URL.createObjectURL;
  const originalRevokeObjectURL = URL.revokeObjectURL;

  beforeEach(() => {
    URL.createObjectURL = vi.fn(() => "blob:nook-vocab-1");
    URL.revokeObjectURL = vi.fn();
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(() => {});
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
    vi.restoreAllMocks();
    URL.createObjectURL = originalCreateObjectURL;
    URL.revokeObjectURL = originalRevokeObjectURL;
  });

  it("closes on Escape, backdrop click, and close button", () => {
    const onClose = vi.fn();
    render(
      <VocabIoModal
        open={true}
        onClose={onClose}
        defaultTier={600}
        customWords={CUSTOM_WORDS}
        activePoolWords={ACTIVE_POOL_WORDS}
        allWords={ALL_WORDS}
        existingStarterWords={["schedule"]}
        onImportWords={vi.fn(async () => {})}
      />
    );

    const dialog = screen.getByRole("dialog");
    expect(dialog.getAttribute("aria-modal")).toBe("true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(onClose).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("vocab-io-backdrop"));
    expect(onClose).toHaveBeenCalledTimes(2);

    fireEvent.click(
      within(dialog).getByRole("button", { name: /Đóng hộp thoại/i })
    );
    expect(onClose).toHaveBeenCalledTimes(3);
  });

  it("shows live counts, skipStarterDuplicates toggle, first 6 preview rows, and submits parsed items", async () => {
    const onImportWords = vi.fn<
      (items: ParsedCustomVocabDraft[]) => Promise<void>
    >(async () => {});
    const onClose = vi.fn();

    render(
      <VocabIoModal
        open={true}
        onClose={onClose}
        defaultTier={600}
        customWords={CUSTOM_WORDS}
        activePoolWords={ACTIVE_POOL_WORDS}
        allWords={ALL_WORDS}
        existingStarterWords={["schedule"]}
        onImportWords={onImportWords}
      />
    );

    const textarea = screen.getByLabelText(/Hoặc dán danh sách từ/i);
    const sampleCsv = [
      "word,meaningVi,tier",
      "onboarding,đã có trong từ của tôi,600",
      "schedule,trùng với 120 từ cơ bản,450",
      ",thiếu từ tiếng Anh,600",
      "alpha,từ 1,750",
      "beta,từ 2,750",
      "gamma,từ 3,750",
      "delta,từ 4,750",
      "epsilon,từ 5,750",
      "zeta,từ 6,750",
      "eta,từ 7,750",
    ].join("\n");

    fireEvent.change(textarea, { target: { value: sampleCsv } });

    expect(screen.getByText(/Hợp lệ:\s*8/i)).toBeTruthy();
    expect(screen.getByText(/Trùng lặp:\s*1/i)).toBeTruthy();
    expect(screen.getByText(/Không hợp lệ:\s*1/i)).toBeTruthy();

    // Preview table caps at 6 rows ("eta" is 8th valid row, should not render in 6-row preview)
    const previewTable = screen.getByRole("table");
    expect(within(previewTable).queryByText("eta")).toBeNull();
    expect(within(previewTable).getByText("schedule")).toBeTruthy();

    const skipCheckbox = screen.getByRole("checkbox", {
      name: /Bỏ qua từ đã có trong bộ 120 từ cơ bản/i,
    });
    fireEvent.click(skipCheckbox);

    // Checkbox remains visible and valid count decreases from 8 to 7
    expect(screen.getByText(/Hợp lệ:\s*7/i)).toBeTruthy();
    expect(
      screen.getByRole("checkbox", {
        name: /Bỏ qua từ đã có trong bộ 120 từ cơ bản/i,
      })
    ).toBeTruthy();

    const submitBtn = screen.getByRole("button", {
      name: /Nhập 7 từ vào Từ của tôi/i,
    });
    await act(async () => {
      fireEvent.click(submitBtn);
    });

    expect(onImportWords).toHaveBeenCalledTimes(1);
    const imported = onImportWords.mock.calls[0]?.[0] ?? [];
    expect(imported).toHaveLength(7);
    expect(imported[0]?.word).toBe("alpha");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("rejects files over 1 MB and guards out-of-order async file reads", async () => {
    render(
      <VocabIoModal
        open={true}
        onClose={vi.fn()}
        defaultTier={450}
        customWords={[]}
        activePoolWords={ACTIVE_POOL_WORDS}
        allWords={ALL_WORDS}
        existingStarterWords={[]}
        onImportWords={vi.fn(async () => {})}
      />
    );

    const fileInput = screen.getByLabelText(/Chọn tệp CSV, TSV hoặc TXT/i);

    const oversizedFile = new File(["x"], "huge.csv", { type: "text/csv" });
    Object.defineProperty(oversizedFile, "size", { value: 1_048_577 });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [oversizedFile] } });
    });

    expect(screen.getByRole("alert").textContent).toMatch(/1 MB/i);

    // Simulate two overlapping file reads where the first resolves AFTER the second
    let resolveFirst!: (val: string) => void;
    let resolveSecond!: (val: string) => void;
    const firstFile = new File(["stale,cũ"], "first.csv", { type: "text/csv" });
    const secondFile = new File(["fresh,mới"], "second.csv", { type: "text/csv" });
    Object.defineProperty(firstFile, "text", {
      value: () =>
        new Promise<string>((res) => {
          resolveFirst = res;
        }),
    });
    Object.defineProperty(secondFile, "text", {
      value: () =>
        new Promise<string>((res) => {
          resolveSecond = res;
        }),
    });

    fireEvent.change(fileInput, { target: { files: [firstFile] } });
    fireEvent.change(fileInput, { target: { files: [secondFile] } });

    await act(async () => {
      resolveSecond("fresh,mới");
      await Promise.resolve();
    });
    await act(async () => {
      resolveFirst("stale,cũ");
      await Promise.resolve();
    });

    const textarea = screen.getByLabelText(
      /Hoặc dán danh sách từ/i
    ) as HTMLTextAreaElement;
    expect(textarea.value).toBe("fresh,mới");
    expect(screen.getByText(/Đã tải tệp: second\.csv/i)).toBeTruthy();

    // Typing manually cancels a pending async file read and clears stale fileName
    let resolveThird!: (val: string) => void;
    const thirdFile = new File(["late,muộn"], "third.csv", { type: "text/csv" });
    Object.defineProperty(thirdFile, "text", {
      value: () =>
        new Promise<string>((res) => {
          resolveThird = res;
        }),
    });

    fireEvent.change(fileInput, { target: { files: [thirdFile] } });
    fireEvent.change(textarea, { target: { value: "typed,tự gõ" } });

    await act(async () => {
      resolveThird("late,muộn");
      await Promise.resolve();
    });

    expect(textarea.value).toBe("typed,tự gõ");
    expect(screen.queryByText(/Đã tải tệp:/i)).toBeNull();
  });

  it("exports CSV and Anki TSV across scopes and revokes Blob URLs cleanly", () => {
    vi.useFakeTimers();

    const { unmount } = render(
      <VocabIoModal
        open={true}
        onClose={vi.fn()}
        defaultTier={450}
        customWords={CUSTOM_WORDS}
        activePoolWords={ACTIVE_POOL_WORDS}
        allWords={ALL_WORDS}
        existingStarterWords={["schedule"]}
        onImportWords={vi.fn(async () => {})}
      />
    );

    fireEvent.click(screen.getByRole("tab", { name: /Xuất danh sách/i }));

    // Select "Tất cả từ"
    fireEvent.click(screen.getByLabelText(/Tất cả từ/i));

    fireEvent.click(screen.getByRole("button", { name: /Tải CSV \(Excel\)/i }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(1);
    expect(HTMLAnchorElement.prototype.click).toHaveBeenCalledTimes(1);

    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:nook-vocab-1");

    fireEvent.click(screen.getByRole("button", { name: /Tải Anki \(\.txt\)/i }));
    expect(URL.createObjectURL).toHaveBeenCalledTimes(2);

    // Unmounting immediately revokes any remaining pending Blob URL
    unmount();
    expect(URL.revokeObjectURL).toHaveBeenCalledTimes(2);
  });
});
