import { describe, expect, it } from "vitest";
import type { VocabWord } from "@/types/domain";
import {
  MAX_VOCAB_IMPORT_BYTES,
  MAX_VOCAB_IMPORT_ROWS,
  exportVocabToAnkiTsv,
  exportVocabToCsv,
  parseVocabImportText,
} from "./vocab-io";

describe("vocab-io", () => {
  describe("parseVocabImportText", () => {
    it("parses UTF-8 BOM RFC 4180 CSV with header aliases, quoted commas, doubled quotes, and multiline fields", () => {
      const csv = [
        "\uFEFFFront,Back,Phiên âm,Part of speech,Mốc,Chủ đề,Example,Dịch ví dụ",
        'abandon,"bỏ rơi, từ bỏ",/əˈbæn.dən/,v.,600,Kinh doanh,"They had to ""abandon"" the plan.",Họ buộc phải từ bỏ kế hoạch.',
        'contingency,"kế hoạch dự phòng\nthay thế",/kənˈtɪn.dʒən.si/,n.,900+,Quản lý,"Prepare a ""solid"" contingency.",Chuẩn bị phương án dự phòng.',
        "onboarding,hội nhập nhân viên mới,,,,Nhân sự,,",
      ].join("\n");

      const result = parseVocabImportText(csv, {
        defaultTier: 750,
        existingCustomWords: [],
      });

      expect(result.formatDetected).toBe("csv");
      expect(result.invalidCount).toBe(0);
      expect(result.duplicateCount).toBe(0);
      expect(result.errors).toEqual([]);
      expect(result.validItems).toEqual([
        {
          word: "abandon",
          meaningVi: "bỏ rơi, từ bỏ",
          ipa: "/əˈbæn.dən/",
          pos: "v.",
          tier: 600,
          topic: "Kinh doanh",
          exampleEn: 'They had to "abandon" the plan.',
          exampleVi: "Họ buộc phải từ bỏ kế hoạch.",
        },
        {
          word: "contingency",
          meaningVi: "kế hoạch dự phòng thay thế",
          ipa: "/kənˈtɪn.dʒən.si/",
          pos: "n.",
          tier: 900,
          topic: "Quản lý",
          exampleEn: 'Prepare a "solid" contingency.',
          exampleVi: "Chuẩn bị phương án dự phòng.",
        },
        {
          word: "onboarding",
          meaningVi: "hội nhập nhân viên mới",
          ipa: "",
          pos: "",
          tier: 750,
          topic: "Nhân sự",
          exampleEn: "",
          exampleVi: "",
        },
      ]);
    });

    it("parses Anki .txt TSV with metadata comments, strips basic HTML safely, and unescapes entities", () => {
      const ankiText = [
        "\uFEFF#separator:tab",
        "#html:true",
        "#notetype:Basic",
        "#deck:TOEIC 750",
        "#columns:Front\tBack\tTags",
        "",
        "<b>reimburse</b>\t<div>hoàn trả chi phí &amp; công tác phí</div><br><i>rất hay gặp</i>\t/ˌriː.ɪmˈbɜːrs/\tv.\t750\tTài chính\tWe will &quot;reimburse&quot; expenses &lt; 500 &amp;lt; &apos;now&#39;.\tChúng tôi sẽ hoàn trả chi phí.",
        "allocate\tphân bổ, chia ngân sách\t/ˈæl.ə.keɪt/\tv.",
      ].join("\n");

      const result = parseVocabImportText(ankiText, {
        defaultTier: 600,
        existingCustomWords: [],
      });

      expect(result.formatDetected).toBe("anki_tsv");
      expect(result.invalidCount).toBe(0);
      expect(result.validItems).toEqual([
        {
          word: "reimburse",
          meaningVi: "hoàn trả chi phí & công tác phí rất hay gặp",
          ipa: "/ˌriː.ɪmˈbɜːrs/",
          pos: "v.",
          tier: 750,
          topic: "Tài chính",
          exampleEn: `We will "reimburse" expenses < 500 &lt; 'now'.`,
          exampleVi: "Chúng tôi sẽ hoàn trả chi phí.",
        },
        {
          word: "allocate",
          meaningVi: "phân bổ, chia ngân sách",
          ipa: "/ˈæl.ə.keɪt/",
          pos: "v.",
          tier: 600,
          topic: "",
          exampleEn: "",
          exampleVi: "",
        },
      ]);
    });

    it("auto-detects headerless Anki TSV without #separator header even when meanings contain commas", () => {
      const rawTsv = "agenda\tchương trình nghị sự, lịch họp, kế hoạch\t/əˈdʒen.də/\tn.\t450";
      const result = parseVocabImportText(rawTsv, {
        defaultTier: 600,
        existingCustomWords: [],
      });

      expect(result.formatDetected).toBe("anki_tsv");
      expect(result.validItems).toHaveLength(1);
      expect(result.validItems[0]).toMatchObject({
        word: "agenda",
        meaningVi: "chương trình nghị sự, lịch họp, kế hoạch",
        ipa: "/əˈdʒen.də/",
        pos: "n.",
        tier: 450,
      });
    });

    it("ignores Anki 2.1.54+ metadata directives (#notetype column:, #deck column:, #tags:) without breaking header detection", () => {
      const modernAnki = [
        "#separator:tab",
        "#html:false",
        "#notetype column:1",
        "#deck column:2",
        "#tags:toeic",
        "Front\tBack\tMốc",
        "procurement\tmua sắm, thu mua\t750",
        "itinerary\tlịch trình chuyến đi\t600",
      ].join("\n");

      const result = parseVocabImportText(modernAnki, {
        defaultTier: 450,
        existingCustomWords: [],
      });

      expect(result.formatDetected).toBe("anki_tsv");
      expect(result.invalidCount).toBe(0);
      expect(result.errors).toEqual([]);
      expect(result.validItems).toEqual([
        {
          word: "procurement",
          meaningVi: "mua sắm, thu mua",
          ipa: "",
          pos: "",
          tier: 750,
          topic: "",
          exampleEn: "",
          exampleVi: "",
        },
        {
          word: "itinerary",
          meaningVi: "lịch trình chuyến đi",
          ipa: "",
          pos: "",
          tier: 600,
          topic: "",
          exampleEn: "",
          exampleVi: "",
        },
      ]);
    });

    it("deduplicates against existingCustomWords and in-file repeats, tracks starterOverlapCount, and toggles skipStarterDuplicates", () => {
      const input = [
        "word,meaningVi,tier",
        "Onboarding,hội nhập mới,600",
        "Schedule,lịch trình riêng của tôi,450",
        "schedule,trùng trong cùng tệp,450",
        "leverage,tận dụng,750",
        "LEVERAGE,lặp lại khác chữ hoa,750",
      ].join("\n");

      const keepStarter = parseVocabImportText(input, {
        defaultTier: 600,
        existingCustomWords: ["onboarding"],
        existingStarterWords: ["schedule", "receipt"],
        skipStarterDuplicates: false,
      });

      expect(keepStarter.duplicateCount).toBe(3); // Onboarding (existing) + schedule (in-file) + LEVERAGE (in-file)
      expect(keepStarter.starterOverlapCount).toBe(1); // Schedule
      expect(keepStarter.validItems.map((item) => item.word)).toEqual([
        "Schedule",
        "leverage",
      ]);

      const skipStarter = parseVocabImportText(input, {
        defaultTier: 600,
        existingCustomWords: ["onboarding"],
        existingStarterWords: ["schedule", "receipt"],
        skipStarterDuplicates: true,
      });

      expect(skipStarter.duplicateCount).toBe(3);
      expect(skipStarter.starterOverlapCount).toBe(1);
      expect(skipStarter.validItems.map((item) => item.word)).toEqual([
        "leverage",
      ]);
    });

    it("validates required fields and Firestore customVocab max lengths", () => {
      const tooLongWord = "a".repeat(121);
      const tooLongMeaning = "m".repeat(301);
      const tooLongIpa = "/".repeat(150);
      const tooLongPos = "p".repeat(60);
      const tooLongTopic = "t".repeat(100);
      const tooLongExample = "e".repeat(550);

      const input = [
        "word,meaningVi,ipa,pos,tier,topic,exampleEn,exampleVi",
        ",thiếu từ tiếng Anh,,,,,,",
        "missingMeaning,,,,,,,",
        `${tooLongWord},nghĩa hợp lệ,,,,,,`,
        `validWord,${tooLongMeaning},,,,,,`,
        `clampedWord,nghĩa hợp lệ,${tooLongIpa},${tooLongPos},800,${tooLongTopic},${tooLongExample},${tooLongExample}`,
      ].join("\n");

      const result = parseVocabImportText(input, {
        defaultTier: 600,
        existingCustomWords: [],
      });

      expect(result.invalidCount).toBe(4);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.validItems).toHaveLength(1);
      expect(result.validItems[0]).toEqual({
        word: "clampedWord",
        meaningVi: "nghĩa hợp lệ",
        ipa: "/".repeat(120),
        pos: "p".repeat(40),
        tier: 600,
        topic: "t".repeat(80),
        exampleEn: "e".repeat(500),
        exampleVi: "e".repeat(500),
      });
    });

    it("caps accepted rows at MAX_VOCAB_IMPORT_ROWS (200) and reports cappedCount", () => {
      const rows = ["word,meaningVi"];
      for (let i = 1; i <= 212; i += 1) {
        rows.push(`term_${i},nghĩa số ${i}`);
      }

      const result = parseVocabImportText(rows.join("\n"), {
        defaultTier: 450,
        existingCustomWords: [],
      });

      expect(MAX_VOCAB_IMPORT_ROWS).toBe(200);
      expect(result.validItems).toHaveLength(200);
      expect(result.cappedCount).toBe(12);
      expect(result.validItems[0]?.word).toBe("term_1");
      expect(result.validItems[199]?.word).toBe("term_200");
    });

    it("rejects inputs exceeding MAX_VOCAB_IMPORT_BYTES (1 MB)", () => {
      expect(MAX_VOCAB_IMPORT_BYTES).toBe(1_048_576);
      const oversized = "a,b\n".repeat(300_000);
      const result = parseVocabImportText(oversized, {
        defaultTier: 600,
        existingCustomWords: [],
      });
      expect(result.validItems).toEqual([]);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it("ignores leading separator-only blank rows before CSV headers without importing header row as data", () => {
      const csvWithLeadingBlanks = [
        ",,,",
        " , , , ",
        "word,meaningVi,tier,topic",
        "milestone,cột mốc quan trọng,600,Quản lý",
        ",,,",
        "delegate,ủy quyền,750,Nhân sự",
      ].join("\n");

      const result = parseVocabImportText(csvWithLeadingBlanks, {
        defaultTier: 450,
        existingCustomWords: [],
      });

      expect(result.formatDetected).toBe("csv");
      expect(result.invalidCount).toBe(0);
      expect(result.errors).toEqual([]);
      expect(result.validItems).toEqual([
        {
          word: "milestone",
          meaningVi: "cột mốc quan trọng",
          ipa: "",
          pos: "",
          tier: 600,
          topic: "Quản lý",
          exampleEn: "",
          exampleVi: "",
        },
        {
          word: "delegate",
          meaningVi: "ủy quyền",
          ipa: "",
          pos: "",
          tier: 750,
          topic: "Nhân sự",
          exampleEn: "",
          exampleVi: "",
        },
      ]);
    });

    it("respects #tags column:<N> on headerless Anki TSV, extracting tier & topic instead of dumping tags into ipa", () => {
      const ankiWithTagsCol = [
        "#separator:tab",
        "#html:false",
        "#tags column:3",
        "\t\t",
        "reimburse\thoàn trả chi phí\tnook toeic_750 Tài_chính",
        "itinerary\tlịch trình công tác\ttoeic_600",
      ].join("\n");

      const result = parseVocabImportText(ankiWithTagsCol, {
        defaultTier: 450,
        existingCustomWords: [],
      });

      expect(result.formatDetected).toBe("anki_tsv");
      expect(result.invalidCount).toBe(0);
      expect(result.validItems).toEqual([
        {
          word: "reimburse",
          meaningVi: "hoàn trả chi phí",
          ipa: "",
          pos: "",
          tier: 750,
          topic: "Tài chính",
          exampleEn: "",
          exampleVi: "",
        },
        {
          word: "itinerary",
          meaningVi: "lịch trình công tác",
          ipa: "",
          pos: "",
          tier: 600,
          topic: "",
          exampleEn: "",
          exampleVi: "",
        },
      ]);
    });
  });

  describe("exportVocabToCsv", () => {
    it("emits UTF-8 BOM, canonical headers, RFC 4180 quotes, and neutralizes spreadsheet formulas", () => {
      const words: VocabWord[] = [
        {
          id: "w1",
          word: "=CMD('calc')",
          ipa: "/test/",
          pos: "n.",
          meaningVi: "+SUM(A1:A2), nghĩa có dấu phẩy",
          exampleEn: '-1+1 "quoted"\nnext line',
          exampleVi: "@A1",
          tier: 600,
          topic: "\t=1+1",
        },
        {
          id: "w2",
          word: "\r=2+2",
          ipa: "",
          pos: "",
          meaningVi: "bình thường",
          exampleEn: "",
          exampleVi: "",
          tier: 450,
          topic: "Văn phòng",
        },
      ];

      const csv = exportVocabToCsv(words);

      expect(csv.startsWith("\uFEFFword,meaningVi,ipa,pos,tier,topic,exampleEn,exampleVi\n")).toBe(
        true
      );
      expect(csv).toContain("'=CMD('calc')");
      expect(csv).toContain(`"'+SUM(A1:A2), nghĩa có dấu phẩy"`);
      expect(csv).toContain(`"'-1+1 ""quoted""\nnext line"`);
      expect(csv).toContain("'@A1");
      expect(csv).toContain("'\t=1+1");
      expect(csv).toContain(`"'\r=2+2"`);
    });
  });

  describe("exportVocabToAnkiTsv", () => {
    it("emits Anki #separator:tab header and 3 tab-separated columns collapsing tabs and newlines", () => {
      const words: VocabWord[] = [
        {
          id: "w1",
          word: "agenda\titem\n1",
          ipa: "/əˈdʒen.də/",
          pos: "n.",
          meaningVi: "chương trình\r\nhọp\tchính",
          exampleEn: "Review\tthe\nagenda.",
          exampleVi: "Xem lại\nchương trình.",
          tier: 600,
          topic: "Cuộc họp",
        },
      ];

      const tsv = exportVocabToAnkiTsv(words);
      expect(
        tsv.startsWith("#separator:tab\n#html:false\n#tags column:3\n")
      ).toBe(true);

      const lines = tsv.trimEnd().split("\n");
      expect(lines).toHaveLength(4);
      const dataCols = lines[3].split("\t");
      expect(dataCols).toHaveLength(3);
      expect(dataCols[0]).toBe("agenda item 1");
      expect(dataCols[1]).not.toMatch(/[\r\n\t]/);
      expect(dataCols[1]).toContain("chương trình họp chính");
      expect(dataCols[2]).toContain("toeic-600");
    });

    it("roundtrips exportVocabToAnkiTsv -> parseVocabImportText without dumping tags into ipa and preserving words, meanings, and tiers", () => {
      const words: VocabWord[] = [
        {
          id: "w1",
          word: "procurement",
          ipa: "/prəˈkjʊr.mənt/",
          pos: "n.",
          meaningVi: "thu mua, đấu thầu",
          exampleEn: "Approve the procurement plan.",
          exampleVi: "Phê duyệt kế hoạch thu mua.",
          tier: 750,
          topic: "Chuỗi cung ứng",
        },
        {
          id: "w2",
          word: "invoice",
          ipa: "",
          pos: "",
          meaningVi: "hóa đơn thanh toán",
          exampleEn: "",
          exampleVi: "",
          tier: 450,
          topic: "",
        },
      ];

      const tsv = exportVocabToAnkiTsv(words);
      const reimported = parseVocabImportText(tsv, {
        defaultTier: 600,
        existingCustomWords: [],
      });

      expect(reimported.formatDetected).toBe("anki_tsv");
      expect(reimported.invalidCount).toBe(0);
      expect(reimported.validItems).toHaveLength(2);
      expect(reimported.validItems[0]).toMatchObject({
        word: "procurement",
        ipa: "",
        tier: 750,
        topic: "Chuỗi cung ứng",
      });
      expect(reimported.validItems[0]?.meaningVi).toContain("thu mua, đấu thầu");
      expect(reimported.validItems[1]).toEqual({
        word: "invoice",
        meaningVi: "hóa đơn thanh toán",
        ipa: "",
        pos: "",
        tier: 450,
        topic: "",
        exampleEn: "",
        exampleVi: "",
      });
    });
  });
});
