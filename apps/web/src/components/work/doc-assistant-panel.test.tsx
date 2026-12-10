import React from "react";
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DocAssistantPanel } from "./doc-assistant-panel";
import * as docTextExtract from "@/lib/converter/doc-text-extract";
import { formatSummaryAsNoteMarkdown } from "@/lib/converter/doc-assistant-types";
import * as notesSync from "@/lib/notes/sync";

const BANNED_UI_JARGON_RE =
  /(?<![\p{L}\p{N}_])(gemini|ai|model|firestore|firebase|api|sdk|vercel|render|json|zod)(?![\p{L}\p{N}_])/iu;

const authState = vi.hoisted(() => ({
  isDemoMode: false,
  uid: "user-1",
  getIdToken: vi.fn<() => Promise<string>>(),
}));

const firestoreMocks = vi.hoisted(() => ({
  isConfigured: true,
  batchSet: vi.fn(),
  batchCommit: vi.fn<() => Promise<void>>(async () => {}),
  writeBatch: vi.fn(),
  doc: vi.fn((_db: unknown, ...segments: string[]) => ({
    path: segments.join("/"),
    id: segments[segments.length - 1],
  })),
}));

vi.mock("@/components/auth/auth-provider", () => ({
  useAuth: () => ({
    status: "ready",
    user: {
      uid: authState.isDemoMode ? "demo-user" : authState.uid,
      email: authState.isDemoMode ? "demo@nook.local" : "minh@gmail.com",
      displayName: "Minh",
      photoURL: null,
    },
    profile: null,
    isOwner: false,
    errorMessage: null,
    getIdToken: authState.getIdToken,
    signInWithGoogle: vi.fn(),
    signOutUser: vi.fn(),
    enterDemoPreview: vi.fn(),
    isDemoMode: authState.isDemoMode,
  }),
}));

vi.mock("@/lib/firebase/client", () => ({
  isFirebaseConfigured: () => firestoreMocks.isConfigured,
  getFirestoreDb: () => ({ __mockDb: true }),
}));

vi.mock("firebase/firestore", () => ({
  doc: (db: unknown, ...segments: string[]) =>
    firestoreMocks.doc(db, ...segments),
  writeBatch: (...args: unknown[]) => firestoreMocks.writeBatch(...args),
}));

vi.mock("@/lib/notes/sync", () => ({
  saveNoteWithCalendarBatch: vi.fn(async () => ({
    toUpsert: [],
    toDeleteIds: [],
  })),
}));

vi.mock("@/lib/converter/doc-text-extract", async () => {
  const actual = await vi.importActual<
    typeof import("@/lib/converter/doc-text-extract")
  >("@/lib/converter/doc-text-extract");
  return {
    ...actual,
    extractLocalDocumentText: vi.fn(actual.extractLocalDocumentText),
  };
});

describe("DocAssistantPanel", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    authState.isDemoMode = false;
    authState.uid = "user-1";
    authState.getIdToken.mockReset();
    authState.getIdToken.mockResolvedValue("firebase-token-1");

    firestoreMocks.isConfigured = true;
    firestoreMocks.batchSet.mockReset();
    firestoreMocks.batchCommit.mockReset();
    firestoreMocks.batchCommit.mockResolvedValue(undefined);
    firestoreMocks.writeBatch.mockReset();
    firestoreMocks.writeBatch.mockImplementation(() => ({
      set: firestoreMocks.batchSet,
      commit: firestoreMocks.batchCommit,
    }));
    firestoreMocks.doc.mockClear();

    vi.mocked(notesSync.saveNoteWithCalendarBatch).mockClear();
    vi.mocked(docTextExtract.extractLocalDocumentText).mockReset();

    Object.assign(navigator, {
      clipboard: {
        writeText: vi.fn().mockResolvedValue(undefined),
      },
    });
  });

  afterEach(() => {
    cleanup();
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
  });

  it("shows Vietnamese sign-in warning banner and disables submit buttons in Demo Mode without banned jargon", () => {
    authState.isDemoMode = true;
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(<DocAssistantPanel />);

    expect(
      screen.getByText(/đăng nhập bằng tài khoản Google được cấp quyền/i)
    ).toBeTruthy();
    expect(container.textContent ?? "").not.toMatch(BANNED_UI_JARGON_RE);

    const summarizeInput = screen.getByPlaceholderText(
      /Dán nội dung tài liệu, slide, báo cáo cần tóm tắt/i
    );
    fireEvent.change(summarizeInput, {
      target: {
        value:
          "Nội dung mẫu đủ dài hơn hai mươi ký tự để kiểm tra khóa nút gửi ở chế độ xem thử.",
      },
    });

    const summarizeBtn = screen.getByRole("button", {
      name: /^Tóm tắt tài liệu$/i,
    }) as HTMLButtonElement;
    expect(summarizeBtn.disabled).toBe(true);

    // Switch to Sub-mode B (Soát báo cáo & Email) -> submit button also disabled
    fireEvent.click(
      screen.getByRole("tab", { name: /Soát báo cáo & Email/i })
    );
    const polishInput = screen.getByPlaceholderText(
      /Dán đoạn báo cáo đồ án hoặc email cần rà soát văn phong/i
    );
    fireEvent.change(polishInput, {
      target: {
        value:
          "Em chào thầy ạ, em xin phép gửi thầy bản báo cáo tiến độ đồ án tuần này.",
      },
    });

    const polishBtn = screen.getByRole("button", {
      name: /^Rà soát văn phong$/i,
    }) as HTMLButtonElement;
    expect(polishBtn.disabled).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(container.textContent ?? "").not.toMatch(BANNED_UI_JARGON_RE);
  });

  it("supports Sub-mode A: local file upload + truncation notice, SCANNED_PDF OCR handoff, summarize API, Save Note, and Save Glossary to customVocab", async () => {
    const onSwitchToOcr = vi.fn();
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          mode: "summarize",
          title: "Kiến trúc đồng bộ ngoại tuyến",
          overview: "Tài liệu trình bày mô hình lưu trữ cục bộ và hàng đợi đồng bộ.",
          keyPoints: [
            "Tách lớp đọc ghi dữ liệu rõ ràng",
            "Giảm độ trễ thao tác trên thiết bị di động",
          ],
          actionItems: [
            "Kiểm tra lại chỉ mục truy vấn",
            "Viết kiểm thử đơn vị\ncho bộ đồng bộ",
          ],
          glossary: [
            {
              term: "Idempotency",
              meaningVi: "Tính lũy đẳng khi lặp lại yêu cầu",
            },
            {
              term: "Latency",
              meaningVi: "Độ trễ phản hồi của hệ thống",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { container } = render(
      <DocAssistantPanel onSwitchToOcr={onSwitchToOcr} />
    );

    const fileInput = container.querySelector(
      'input[type="file"]'
    ) as HTMLInputElement;
    expect(fileInput).toBeTruthy();

    // 1. Local .txt upload with truncated === true
    vi.mocked(docTextExtract.extractLocalDocumentText).mockResolvedValueOnce({
      text: "Báo cáo đồ án tốt nghiệp về kiến trúc đồng bộ dữ liệu thời gian thực.",
      sourceName: "Bao_cao_do_an",
      truncated: true,
      pageCount: 30,
    });
    const txtFile = new File(["sample"], "Bao_cao_do_an.txt", {
      type: "text/plain",
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [txtFile] } });
    });

    const titleInput = screen.getByPlaceholderText(
      /Tiêu đề tài liệu/i
    ) as HTMLInputElement;
    const textArea = screen.getByPlaceholderText(
      /Dán nội dung tài liệu, slide, báo cáo cần tóm tắt/i
    ) as HTMLTextAreaElement;
    expect(titleInput.value).toBe("Bao_cao_do_an");
    expect(textArea.value).toBe(
      "Báo cáo đồ án tốt nghiệp về kiến trúc đồng bộ dữ liệu thời gian thực."
    );
    expect(screen.getByText(/đã lấy tối đa 25 trang đầu/i)).toBeTruthy();

    // 2. Scanned PDF failure -> displays error + "Mở tab Trích chữ (OCR)" action button
    vi.mocked(docTextExtract.extractLocalDocumentText).mockRejectedValueOnce(
      new docTextExtract.DocExtractError(
        "File PDF này có vẻ là bản scan dạng ảnh (không có lớp chữ chọn được).",
        "SCANNED_PDF"
      )
    );
    const scanPdf = new File(["%PDF-1.4"], "scan.pdf", {
      type: "application/pdf",
    });

    await act(async () => {
      fireEvent.change(fileInput, { target: { files: [scanPdf] } });
    });

    expect(screen.getByRole("alert").textContent).toContain(
      "File PDF này có vẻ là bản scan dạng ảnh"
    );
    const switchOcrBtn = screen.getByRole("button", {
      name: /Mở tab Trích chữ \(OCR\)/i,
    });
    fireEvent.click(switchOcrBtn);
    expect(onSwitchToOcr).toHaveBeenCalledTimes(1);

    // 3. Submit summarize request
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /^Tóm tắt tài liệu$/i })
      );
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/converter/assist",
      expect.objectContaining({
        method: "POST",
        headers: expect.objectContaining({
          Authorization: "Bearer firebase-token-1",
          "Content-Type": "application/json",
        }),
        body: JSON.stringify({
          mode: "summarize",
          text: "Báo cáo đồ án tốt nghiệp về kiến trúc đồng bộ dữ liệu thời gian thực.",
          title: "Bao_cao_do_an",
        }),
      })
    );

    expect(screen.getByText(/Tổng quan/i)).toBeTruthy();
    expect(screen.getByText(/Ý chính cần nhớ/i)).toBeTruthy();
    expect(screen.getByText(/Việc cần làm/i)).toBeTruthy();
    expect(screen.getByText(/Thuật ngữ chuyên ngành/i)).toBeTruthy();
    expect(screen.getByText("Idempotency")).toBeTruthy();
    expect(screen.getByText("Tính lũy đẳng khi lặp lại yêu cầu")).toBeTruthy();

    // 4. Copy summary
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Sao chép tóm tắt/i })
      );
    });
    expect(navigator.clipboard.writeText).toHaveBeenCalledTimes(1);

    // 5. Save into Notes with - [ ] checklists and tags ["tài liệu", "tóm tắt"]
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Lưu vào Ghi chú/i }));
    });

    expect(notesSync.saveNoteWithCalendarBatch).toHaveBeenCalledWith(
      "user-1",
      expect.objectContaining({
        title: "Kiến trúc đồng bộ ngoại tuyến",
        content: expect.stringContaining(
          "- [ ] Viết kiểm thử đơn vị cho bộ đồng bộ"
        ),
        tags: ["tài liệu", "tóm tắt"],
        pinned: false,
        ignoredLineKeys: [],
      }),
      [],
      expect.any(Date)
    );

    // 6. Save glossary terms to users/{uid}/customVocab/{wordId} with exact isValidCustomVocab schema
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /Lưu thuật ngữ vào Từ vựng/i })
      );
    });

    expect(firestoreMocks.writeBatch).toHaveBeenCalledTimes(1);
    expect(firestoreMocks.batchCommit).toHaveBeenCalledTimes(1);
    expect(firestoreMocks.batchSet).toHaveBeenCalledTimes(2);

    const [firstRef, firstPayload] = firestoreMocks.batchSet.mock.calls[0] as [
      { path: string; id: string },
      Record<string, unknown>,
    ];
    expect(firstRef.path).toMatch(/^users\/user-1\/customVocab\/cv_doc_/);
    expect(firstRef.id.length).toBeLessThanOrEqual(128);
    expect(Object.keys(firstPayload).sort()).toEqual([
      "createdAt",
      "exampleEn",
      "exampleVi",
      "id",
      "ipa",
      "isCustom",
      "meaningVi",
      "pos",
      "tier",
      "topic",
      "word",
    ]);
    expect(firstPayload).toEqual({
      id: firstRef.id,
      word: "Idempotency",
      ipa: "",
      pos: "",
      meaningVi: "Tính lũy đẳng khi lặp lại yêu cầu",
      exampleEn: "",
      exampleVi: "",
      tier: 750,
      topic: "Tài liệu",
      isCustom: true,
      createdAt: expect.any(Number),
    });

    expect(container.textContent ?? "").not.toMatch(BANNED_UI_JARGON_RE);
  });

  it("supports Sub-mode B: style selection, polish API request, feedback/edits display, and replacing draft input", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          mode: "polish",
          revisedText:
            "Kính gửi thầy Minh, em xin phép gửi thầy bản báo cáo tiến độ tuần 5 của đồ án tốt nghiệp.",
          summaryVi: "Đã chuẩn hóa lời chào và văn phong trang trọng hơn.",
          edits: [
            {
              original: "Chào thầy, em gửi thầy báo cáo tuần 5 nha.",
              improved:
                "Kính gửi thầy Minh, em xin phép gửi thầy bản báo cáo tiến độ tuần 5 của đồ án tốt nghiệp.",
              reasonVi: "Dùng cách xưng hô lịch sự phù hợp email gửi giảng viên.",
            },
          ],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      )
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    render(<DocAssistantPanel />);

    fireEvent.click(
      screen.getByRole("tab", { name: /Soát báo cáo & Email/i })
    );

    const emailStyleBtn = screen.getByRole("button", {
      name: /Email \/ GVHD \(Việt\)/i,
    });
    fireEvent.click(emailStyleBtn);
    expect(emailStyleBtn.getAttribute("aria-pressed")).toBe("true");

    const draftTextarea = screen.getByPlaceholderText(
      /Dán đoạn báo cáo đồ án hoặc email cần rà soát văn phong/i
    ) as HTMLTextAreaElement;
    fireEvent.change(draftTextarea, {
      target: { value: "Chào thầy, em gửi thầy báo cáo tuần 5 nha." },
    });

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /^Rà soát văn phong$/i })
      );
    });

    expect(fetchMock).toHaveBeenCalledWith(
      "/api/converter/assist",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          mode: "polish",
          text: "Chào thầy, em gửi thầy báo cáo tuần 5 nha.",
          style: "email_vi",
        }),
      })
    );

    expect(screen.getByText(/Bản đã chỉnh sửa/i)).toBeTruthy();
    expect(screen.getByText(/Nhận xét tổng quan/i)).toBeTruthy();
    expect(
      screen.getByText(/Đã chuẩn hóa lời chào và văn phong trang trọng hơn\./i)
    ).toBeTruthy();
    expect(screen.getByText(/Các điểm đã chỉnh sửa/i)).toBeTruthy();
    expect(
      screen.getByText(/Dùng cách xưng hô lịch sự phù hợp email gửi giảng viên\./i)
    ).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: /Thay vào ô nhập/i }));
    expect(draftTextarea.value).toBe(
      "Kính gửi thầy Minh, em xin phép gửi thầy bản báo cáo tiến độ tuần 5 của đồ án tốt nghiệp."
    );
  });

  it("handles validation, AbortController cancellation, seedToken handoff, and embedded newline collapse in Note Markdown", async () => {
    const fetchMock = vi.fn(
      (_input: RequestInfo | URL, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            reject(new DOMException("Aborted", "AbortError"));
          });
        })
    );
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const { rerender } = render(
      <DocAssistantPanel
        initialText="Nội dung ban đầu từ trang trích chữ đủ dài để tóm tắt ngay."
        initialTitle="Ghi chú OCR"
        seedToken={1}
      />
    );

    const textArea = screen.getByPlaceholderText(
      /Dán nội dung tài liệu, slide, báo cáo cần tóm tắt/i
    ) as HTMLTextAreaElement;
    const titleInput = screen.getByPlaceholderText(
      /Tiêu đề tài liệu/i
    ) as HTMLInputElement;
    expect(textArea.value).toBe(
      "Nội dung ban đầu từ trang trích chữ đủ dài để tóm tắt ngay."
    );
    expect(titleInput.value).toBe("Ghi chú OCR");

    // Trigger pending request and cancel via Hủy
    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /^Tóm tắt tài liệu$/i })
      );
      await Promise.resolve();
    });

    const signal = fetchMock.mock.calls[0]?.[1]?.signal;
    expect(signal?.aborted).toBe(false);

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Hủy/i }));
      await Promise.resolve();
    });
    expect(signal?.aborted).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();

    // Validation error when < 20 chars
    fireEvent.change(textArea, { target: { value: "Quá ngắn" } });
    fireEvent.click(
      screen.getByRole("button", { name: /^Tóm tắt tài liệu$/i })
    );
    expect(screen.getByRole("alert").textContent).toMatch(/20 ký tự/i);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Switch to polish then receive new seedToken -> switches back to summarize & clears alert
    fireEvent.click(
      screen.getByRole("tab", { name: /Soát báo cáo & Email/i })
    );
    rerender(
      <DocAssistantPanel
        initialText="Văn bản OCR đợt 2 đầy đủ nội dung hơn hai mươi ký tự."
        initialTitle="Tài liệu đợt 2"
        seedToken={2}
      />
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      (
        screen.getByPlaceholderText(
          /Dán nội dung tài liệu, slide, báo cáo cần tóm tắt/i
        ) as HTMLTextAreaElement
      ).value
    ).toBe("Văn bản OCR đợt 2 đầy đủ nội dung hơn hai mươi ký tự.");

    // Direct unit check on formatSummaryAsNoteMarkdown collapsing embedded newlines in actionItems
    const md = formatSummaryAsNoteMarkdown({
      mode: "summarize",
      title: "Kiểm tra dòng",
      overview: "Tổng quan ngắn gọn.",
      keyPoints: ["Ý 1\nchi tiết"],
      actionItems: ["- [ ] Dòng đầu\n  dòng hai\r\ndòng ba"],
      glossary: [],
    });
    expect(md).toContain("- Ý 1 chi tiết");
    expect(md).toContain("- [ ] Dòng đầu dòng hai dòng ba");
  });

  it("aborts superseded requests and preserves isLoading until the latest active request settles", async () => {
    type DeferredFetch = {
      promise: Promise<Response>;
      resolve: (res: Response) => void;
      reject: (err: unknown) => void;
    };
    const createDeferredFetch = (): DeferredFetch => {
      let resolve!: (res: Response) => void;
      let reject!: (err: unknown) => void;
      const promise = new Promise<Response>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      return { promise, resolve, reject };
    };

    const deferredQueue: DeferredFetch[] = [];
    const fetchMock = vi.fn(() => {
      const next = createDeferredFetch();
      deferredQueue.push(next);
      return next.promise;
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    // 1. Synchronous double-submit: Request 1 is aborted by Request 2 before fetch,
    // and Request 1's early finally must NOT clear isLoading while Request 2 is pending.
    const { rerender } = render(
      <DocAssistantPanel
        initialText="Nội dung ban đầu đủ dài hơn hai mươi ký tự để kiểm tra trùng lặp."
        initialTitle="Đợt 1"
        seedToken={1}
      />
    );

    const submitBtn = screen.getByRole("button", { name: /^Tóm tắt tài liệu$/i });
    await act(async () => {
      fireEvent.click(submitBtn);
      fireEvent.click(submitBtn);
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: /Hủy/i })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /Đang tóm tắt/i }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    // 2. Late-settling fetch from an aborted Request 1 after seedToken + Request 2 started:
    // Request 1's finally must NOT clear isLoading for Request 2.
    rerender(
      <DocAssistantPanel
        initialText="Nội dung mới đợt 2 đủ dài hơn hai mươi ký tự để kiểm tra tải."
        initialTitle="Đợt 2"
        seedToken={2}
      />
    );

    await act(async () => {
      fireEvent.click(
        screen.getByRole("button", { name: /^Tóm tắt tài liệu$/i })
      );
      await Promise.resolve();
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(screen.getByRole("button", { name: /Hủy/i })).toBeTruthy();

    // Settle Request 1 late (aborted) -> Request 2 must STILL show loading state!
    await act(async () => {
      deferredQueue[0].reject(new DOMException("Aborted", "AbortError"));
      await Promise.resolve();
    });

    expect(screen.getByRole("button", { name: /Hủy/i })).toBeTruthy();
    expect(
      (screen.getByRole("button", { name: /Đang tóm tắt/i }) as HTMLButtonElement)
        .disabled
    ).toBe(true);
    expect(screen.queryByRole("alert")).toBeNull();

    // Resolve Request 2 cleanly (including duplicate glossary term names to ensure stable React keys)
    await act(async () => {
      deferredQueue[1].resolve(
        new Response(
          JSON.stringify({
            mode: "summarize",
            title: "Kết quả đợt 2",
            overview: "Tóm tắt mới nhất đã hoàn tất.",
            keyPoints: ["Ý mới"],
            actionItems: [],
            glossary: [
              { term: "Token", meaningVi: "Mã thông báo" },
              { term: "Token", meaningVi: "Mã xác thực" },
            ],
          }),
          { status: 200, headers: { "Content-Type": "application/json" } }
        )
      );
      await Promise.resolve();
    });

    expect(screen.queryByRole("button", { name: /Hủy/i })).toBeNull();
    expect(screen.getByText("Kết quả đợt 2")).toBeTruthy();
    expect(screen.getByText("Tóm tắt mới nhất đã hoàn tất.")).toBeTruthy();
  });
});
