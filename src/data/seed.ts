import type { DatabaseState } from '../types/schema';

export const SEED_OWNER_ID = '00000000-0000-4000-8000-000000000001';

export const SEED_IDS = {
  WS_STUDY: '11111111-1111-4111-8111-111111111101',
  WS_WORK: '11111111-1111-4111-8111-111111111102',

  ST_QUAN: '22222222-2222-4222-8222-222222222201',
  ST_LAN: '22222222-2222-4222-8222-222222222202',
  ST_HA: '22222222-2222-4222-8222-222222222203',

  SP_NCKH: '33333333-3333-4333-8333-333333333301',
  SP_ECON: '33333333-3333-4333-8333-333333333302',
  SP_NOVA: '33333333-3333-4333-8333-333333333303',

  DOC_1: '44444444-4444-4444-8444-444444444401',
  DOC_2: '44444444-4444-4444-8444-444444444402',
  DOC_3: '44444444-4444-4444-8444-444444444403',
  DOC_4: '44444444-4444-4444-8444-444444444404',
  DOC_5: '44444444-4444-4444-8444-444444444405',
  DOC_6: '44444444-4444-4444-8444-444444444406',

  NOTE_1: '55555555-5555-4555-8555-555555555501',
  NOTE_2: '55555555-5555-4555-8555-555555555502',
  NOTE_3: '55555555-5555-4555-8555-555555555503',
  NOTE_4: '55555555-5555-4555-8555-555555555504',

  RULE_1: '66666666-6666-4666-8666-666666666601',
  RULE_2: '66666666-6666-4666-8666-666666666602',
  RULE_3: '66666666-6666-4666-8666-666666666603',
  RULE_4: '66666666-6666-4666-8666-666666666604',
  RULE_5: '66666666-6666-4666-8666-666666666605',
  RULE_6: '66666666-6666-4666-8666-666666666606',
  RULE_7: '66666666-6666-4666-8666-666666666607',
  RULE_8: '66666666-6666-4666-8666-666666666608',
  RULE_9: '66666666-6666-4666-8666-666666666609',
  RULE_10: '66666666-6666-4666-8666-666666666610',
  RULE_11: '66666666-6666-4666-8666-666666666611',

  DEL_1: '77777777-7777-4777-8777-777777777701',
  DEL_2: '77777777-7777-4777-8777-777777777702',
  DEL_3: '77777777-7777-4777-8777-777777777703',
  DEL_4: '77777777-7777-4777-8777-777777777704',
  DEL_5: '77777777-7777-4777-8777-777777777705',
} as const;

function offsetIsoFromNow(daysOffset: number, hour = 23, minute = 59): string {
  const d = new Date();
  d.setDate(d.getDate() + daysOffset);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(hour)}:${pad(minute)}:00+07:00`;
}

export function createInitialSeedData(ownerId: string = SEED_OWNER_ID): DatabaseState {
  return {
    workspaces: [
      {
        id: SEED_IDS.WS_STUDY,
        owner_id: ownerId,
        name: 'Học tập — Học kỳ 1 (2026–2027)',
        type: 'study',
        allow_public_share: true,
      },
      {
        id: SEED_IDS.WS_WORK,
        owner_id: ownerId,
        name: 'Công việc cá nhân (Riêng tư)',
        type: 'work',
        allow_public_share: false,
      },
    ],
    stakeholders: [
      {
        id: SEED_IDS.ST_QUAN,
        workspace_id: SEED_IDS.WS_STUDY,
        name: 'TS. Nguyễn Minh Quân',
        role: 'Giảng viên phụ trách NCKH301',
        contact_info: 'quan.nm@university.edu.vn · Giờ tiếp SV: Thứ 4 (14:00–16:00)',
        unspoken_rules_text:
          'Tiêu đề email bắt buộc bắt đầu bằng [NCKH301][MSSV]. Thầy đặc biệt khắt khe về chuẩn trích dẫn APA 7 và không chấp nhận bài nộp sau hạn LMS dù chỉ 1 phút.',
      },
      {
        id: SEED_IDS.ST_LAN,
        workspace_id: SEED_IDS.WS_STUDY,
        name: 'PGS.TS. Trần Thị Lan',
        role: 'Giảng viên Kinh tế Lượng Ứng dụng',
        contact_info: 'lan.tt@university.edu.vn · Văn phòng B304',
        unspoken_rules_text:
          'Mọi kết quả hồi quy Stata/R phải đính kèm bảng kiểm định đa cộng tuyến VIF và phương sai sai số thay đổi.',
      },
      {
        id: SEED_IDS.ST_HA,
        workspace_id: SEED_IDS.WS_WORK,
        name: 'Lê Thu Hà',
        role: 'Account Director · Nova Retail',
        contact_info: 'ha.le@novaretail.vn · Slack #proj-nova-q4',
        unspoken_rules_text:
          'Luôn mở đầu tài liệu gửi khách bằng Tóm tắt điều hành tối đa 5 gạch đầu dòng. Không gửi file thô chưa qua kiểm duyệt nội bộ sau 18:00.',
      },
    ],
    spaces: [
      {
        id: SEED_IDS.SP_NCKH,
        workspace_id: SEED_IDS.WS_STUDY,
        name: 'Phương pháp Nghiên cứu Khoa học',
        code: 'NCKH301',
        stakeholder_id: SEED_IDS.ST_QUAN,
        semester_or_client: 'HK1 2026–2027 · 3 Tín chỉ',
        calendar_keyword: 'NCKH301',
        pinned_links_json: [
          {
            id: 'lnk-1',
            label: 'Cổng nộp bài LMS',
            url: 'https://lms.university.edu.vn/course/nckh301',
          },
          {
            id: 'lnk-2',
            label: 'Hướng dẫn trích dẫn APA 7',
            url: 'https://apastyle.apa.org/style-grammar-guidelines/references',
          },
          {
            id: 'lnk-3',
            label: 'Thư mục tài liệu lớp',
            url: 'https://drive.google.com',
          },
        ],
      },
      {
        id: SEED_IDS.SP_ECON,
        workspace_id: SEED_IDS.WS_STUDY,
        name: 'Kinh tế Lượng Ứng dụng',
        code: 'ECON204',
        stakeholder_id: SEED_IDS.ST_LAN,
        semester_or_client: 'HK1 2026–2027 · 3 Tín chỉ',
        calendar_keyword: 'ECON204',
        pinned_links_json: [
          {
            id: 'lnk-4',
            label: 'Bộ dữ liệu thực hành Stata',
            url: 'https://drive.google.com',
          },
        ],
      },
      {
        id: SEED_IDS.SP_NOVA,
        workspace_id: SEED_IDS.WS_WORK,
        name: 'Chiến dịch Ra mắt Q4 — Nova Retail',
        code: 'NOVA-Q4',
        stakeholder_id: SEED_IDS.ST_HA,
        semester_or_client: 'Khách hàng: Nova Retail · Hợp đồng Q4',
        calendar_keyword: 'Nova Retail',
        is_sensitive: true,
        pinned_links_json: [
          {
            id: 'lnk-5',
            label: 'Brief Chiến dịch Q4 (Bản chốt)',
            url: 'https://docs.google.com',
          },
          {
            id: 'lnk-6',
            label: 'Bảng theo dõi KPI tuần',
            url: 'https://sheets.google.com',
          },
        ],
      },
    ],
    documents: [
      {
        id: SEED_IDS.DOC_1,
        workspace_id: SEED_IDS.WS_STUDY,
        space_id: SEED_IDS.SP_NCKH,
        uploader_id: ownerId,
        title: 'Hướng dẫn ôn thi cuối kỳ & Tiêu chí chấm tiểu luận NCKH301.pdf',
        file_url: 'https://lms.university.edu.vn/files/nckh301-huong-dan-cuoi-ky.pdf',
        file_type: 'pdf',
        tags_array: ['thi cuối kì', 'tiểu luận', 'rubric', 'APA 7'],
        exam_or_phase_tag: 'Cuối kỳ',
        summary_text:
          'Tổng hợp cấu trúc đề thi cuối kỳ, thang điểm chấm tiểu luận (60% tổng điểm) và các lỗi trừ điểm hình thức thường gặp.',
        content_text:
          'HƯỚNG DẪN ÔN THI CUỐI KỲ & TIÊU CHÍ CHẤM TIỂU LUẬN — MÔN NCKH301.\n\n1. Tỷ trọng điểm cuối kỳ: Tiểu luận nghiên cứu cá nhân chiếm 60% điểm kết thúc học phần.\n2. Yêu cầu cấu trúc: Mở đầu (250–400 từ nêu tính cấp thiết và mục tiêu), Tổng quan nghiên cứu, Phương pháp nghiên cứu, Kết quả & Bàn luận, Kết luận & Tài liệu tham khảo chuẩn APA 7.\n3. Quy định đặt tên tệp nộp LMS: MSSV_HoTen_NCKH301_CuoiKy.pdf (chỉ nhận định dạng PDF).\n4. Các lỗi bị trừ trực tiếp 1.0–2.0 điểm: Trích dẫn Wikipedia hoặc blog cá nhân; dùng đại từ ngôi thứ nhất ("em", "tôi", "nhóm em"); bảng biểu thiếu tên bảng ở trên hoặc thiếu dòng "Nguồn:" ở dưới.',
        created_at: offsetIsoFromNow(-12, 9, 15),
      },
      {
        id: SEED_IDS.DOC_2,
        workspace_id: SEED_IDS.WS_STUDY,
        space_id: SEED_IDS.SP_NCKH,
        uploader_id: ownerId,
        title: 'Slide Tuần 6 — Trích dẫn APA 7 & Phòng tránh đạo văn.pptx',
        file_url: 'https://lms.university.edu.vn/files/nckh301-slide-tuan-6-apa7.pptx',
        file_type: 'pptx',
        tags_array: ['APA 7', 'trích dẫn', 'đạo văn', 'slide bài giảng'],
        exam_or_phase_tag: 'Giữa kỳ',
        summary_text:
          'Slide bài giảng chi tiết cách trích dẫn trong văn bản (in-text citation) và lập danh mục tài liệu tham khảo chuẩn APA phiên bản 7.',
        content_text:
          'SLIDE TUẦN 6: CHUẨN TRÍCH DẪN APA 7.\n- Trích dẫn 1 tác giả: (Nguyễn, 2024).\n- Trích dẫn 2 tác giả: (Trần & Lê, 2023).\n- Trích dẫn từ 3 tác giả trở lên: (Phạm et al., 2025).\n- Nguồn uy tín: Tạp chí khoa học có phản biện (peer-reviewed), sách chuyên khảo, báo cáo Tổng cục Thống kê. Tuyệt đối không trích dẫn Wikipedia, trang tin tổng hợp không rõ tác giả.\n- Tỷ lệ trùng lặp Turnitin cho phép tối đa 18% (không tính danh mục tài liệu tham khảo).',
        created_at: offsetIsoFromNow(-18, 14, 0),
      },
      {
        id: SEED_IDS.DOC_3,
        workspace_id: SEED_IDS.WS_STUDY,
        space_id: SEED_IDS.SP_NCKH,
        uploader_id: ownerId,
        title: 'Đề cương chi tiết học phần NCKH301 (2026–2027).docx',
        file_url: 'https://lms.university.edu.vn/files/nckh301-syllabus.docx',
        file_type: 'docx',
        tags_array: ['đề cương', 'lộ trình', 'NCKH'],
        exam_or_phase_tag: 'NCKH',
        summary_text:
          'Lịch trình 15 tuần học, phân bổ điểm chuyên cần (10%), giữa kỳ (30%) và tiểu luận cuối kỳ (60%).',
        content_text:
          'ĐỀ CƯƠNG CHI TIẾT HỌC PHẦN: PHƯƠNG PHÁP NGHIÊN CỨU KHOA HỌC (NCKH301).\n- Tuần 1–4: Xác định vấn đề nghiên cứu và tổng quan tài liệu.\n- Tuần 5–8: Thiết kế nghiên cứu định lượng & định tính, bảo vệ đề cương giữa kỳ.\n- Tuần 9–13: Thu thập và phân tích dữ liệu.\n- Tuần 14–15: Hoàn thiện báo cáo tiểu luận cuối kỳ và nộp bản PDF lên hệ thống LMS.',
        created_at: offsetIsoFromNow(-40, 8, 0),
      },
      {
        id: SEED_IDS.DOC_4,
        workspace_id: SEED_IDS.WS_STUDY,
        space_id: SEED_IDS.SP_ECON,
        uploader_id: ownerId,
        title: 'Tổng hợp công thức ôn thi cuối kỳ Kinh tế Lượng (ECON204).pdf',
        file_url: 'https://lms.university.edu.vn/files/econ204-on-thi-cuoi-ky.pdf',
        file_type: 'pdf',
        tags_array: ['thi cuối kì', 'hồi quy', 'VIF', 'Stata'],
        exam_or_phase_tag: 'Cuối kỳ',
        summary_text:
          'Bảng tra cứu kiểm định giả thuyết t, F, phát hiện đa cộng tuyến VIF > 10 và kiểm định White cho phương sai sai số thay đổi.',
        content_text:
          'ÔN THI CUỐI KỲ KINH TẾ LƯỢNG ỨNG DỤNG (ECON204).\n1. Kiểm định đa cộng tuyến: Hệ số phóng đại phương sai VIF > 10 báo hiệu đa cộng tuyến nghiêm trọng.\n2. Phương sai sai số thay đổi: Dùng kiểm định White hoặc Breusch-Pagan; khắc phục bằng sai số chuẩn vững (Robust Standard Errors).\n3. Tự tương quan chuỗi thời gian: Kiểm định Durbin-Watson và Breusch-Godfrey.',
        created_at: offsetIsoFromNow(-5, 19, 30),
      },
      {
        id: SEED_IDS.DOC_5,
        workspace_id: SEED_IDS.WS_WORK,
        space_id: SEED_IDS.SP_NOVA,
        uploader_id: ownerId,
        title: 'Brief Chiến dịch Ra mắt Q4 — Nova Retail (Bản chốt nội bộ).pdf',
        file_url: 'https://docs.google.com/document/d/nova-q4-brief',
        file_type: 'pdf',
        tags_array: ['brief', 'Nova Retail', 'Q4', 'KPI'],
        exam_or_phase_tag: 'Khởi động',
        summary_text:
          'Mục tiêu truyền thông Q4, tệp khách hàng mục tiêu tại TP.HCM & Hà Nội, quy chuẩn gọi tên thương hiệu Nova Retail và mốc bàn giao.',
        content_text:
          'BRIEF CHIẾN DỊCH RA MẮT Q4 — KHÁCH HÀNG: NOVA RETAIL.\n- Tên thương hiệu chuẩn bắt buộc: "Nova Retail" (tuyệt đối không viết dính "Novaretail" hay viết tắt "NR").\n- Mục tiêu KPI: 45.000 lượt đăng ký thành viên mới và 12.000 đơn hàng đầu tiên trong 6 tuần.\n- Định dạng file bàn giao: PDF chuẩn in ấn và trình chiếu, tên tệp theo cú pháp NovaRetail_Proposal_Q4_v1.pdf.\n- Lưu ý bảo mật: Mọi số liệu giá vốn và biên lợi nhuận đại lý chỉ lưu ở bảng nội bộ, không đưa vào đề xuất gửi khách hàng.',
        is_sensitive: true,
        created_at: offsetIsoFromNow(-10, 10, 0),
      },
      {
        id: SEED_IDS.DOC_6,
        workspace_id: SEED_IDS.WS_WORK,
        space_id: SEED_IDS.SP_NOVA,
        uploader_id: ownerId,
        title: 'Bảng chiết tính ngân sách & biên lợi nhuận Q4 (Mật).docx',
        file_url: 'https://docs.google.com/spreadsheets/d/nova-q4-budget-internal',
        file_type: 'docx',
        tags_array: ['ngân sách', 'nội bộ', 'mật'],
        exam_or_phase_tag: 'Nội bộ',
        summary_text:
          'Chi tiết đơn giá nhà cung cấp, chi phí sản xuất gốc và biên lợi nhuận dự kiến (chỉ xem nội bộ, không chia sẻ khách hàng).',
        content_text:
          'BẢNG CHIẾT TÍNH NỘI BỘ — KHÔNG GỬI KHÁCH HÀNG.\n- Tổng ngân sách đề xuất khách hàng: 680.000.000 VNĐ.\n- Giá vốn sản xuất & booking media: 475.000.000 VNĐ.\n- Biên lợi nhuận mục tiêu: 30.1%.\n- Người phê duyệt chi phí: Lê Thu Hà (Account Director).',
        is_sensitive: true,
        created_at: offsetIsoFromNow(-6, 16, 45),
      },
    ],
    notes: [
      {
        id: SEED_IDS.NOTE_1,
        space_id: SEED_IDS.SP_NCKH,
        title: 'Buổi 6 — Chuẩn trích dẫn APA 7 & Lưu ý chấm tiểu luận cuối kỳ',
        note_kind: 'lecture',
        attached_document_id: SEED_IDS.DOC_1,
        content_json: {
          body: [
            '# Tóm tắt buổi học về quy chuẩn trình bày Tiểu luận NCKH301',
            '',
            'Thầy Nguyễn Minh Quân nhấn mạnh 4 tiêu chí rà soát đầu tiên khi chấm bài cuối kỳ:',
            '- Tính cấp thiết của đề tài phải gắn với bối cảnh dữ liệu 2023–2026.',
            '- Bảng số liệu khảo sát cần đánh số rõ (VD: Bảng 2.1) đặt trên bảng, kèm dòng "Nguồn:" ở ngay dưới bảng.',
            '- Tuyệt đối không dùng đại từ "em", "nhóm em", "tôi" trong toàn bộ văn bản báo cáo.',
            '',
            'Mẹo thao tác nhanh trong ghi chú này:',
            'Gõ /luuy Không nộp trễ hạn LMS dù chỉ 1 phút vì hệ thống tự động khóa cổng nộp bài.',
            'Hoặc bôi đen bất kỳ câu nào phía trên để trích xuất trực tiếp thành Quy tắc kiểm duyệt hoặc Đầu việc nộp bài.',
          ].join('\n'),
        },
        updated_at: offsetIsoFromNow(-2, 15, 30),
        created_at: offsetIsoFromNow(-4, 9, 0),
      },
      {
        id: SEED_IDS.NOTE_2,
        space_id: SEED_IDS.SP_NCKH,
        title: 'Dàn ý sơ bộ Tiểu luận: Tác động của AI tạo sinh đến năng suất học tập SV',
        note_kind: 'brief',
        attached_document_id: SEED_IDS.DOC_3,
        content_json: {
          body: [
            '# Dàn ý đề cương tiểu luận NCKH301',
            '',
            '1. Mở đầu: Bối cảnh sinh viên sử dụng công cụ AI trong nghiên cứu và tổng hợp tài liệu.',
            '2. Tổng quan nghiên cứu: Tổng hợp 8 bài báo bình duyệt giai đoạn 2023–2026.',
            '3. Phương pháp nghiên cứu: Khảo sát định lượng n = 220 sinh viên đại học tại TP.HCM, xử lý dữ liệu bằng SPSS.',
            '4. Dự kiến kết quả và hàm ý quản trị đào tạo.',
          ].join('\n'),
        },
        updated_at: offsetIsoFromNow(-1, 21, 10),
        created_at: offsetIsoFromNow(-3, 20, 0),
      },
      {
        id: SEED_IDS.NOTE_3,
        space_id: SEED_IDS.SP_ECON,
        title: 'Ghi chú thực hành Stata — Kiểm định đa cộng tuyến và tự tương quan',
        note_kind: 'lecture',
        attached_document_id: SEED_IDS.DOC_4,
        content_json: {
          body: [
            '# Lệnh Stata trọng tâm cho bài tập lớn ECON204',
            '',
            '- Hồi quy OLS cơ bản: reg y x1 x2 x3',
            '- Kiểm định đa cộng tuyến: estat vif (nếu VIF > 10 cần xem xét loại biến hoặc tăng cỡ mẫu)',
            '- Kiểm định phương sai sai số thay đổi: estat hettest và estat imtest, white',
            '- Khắc phục sai số chuẩn vững: reg y x1 x2 x3, robust',
          ].join('\n'),
        },
        updated_at: offsetIsoFromNow(-3, 11, 20),
        created_at: offsetIsoFromNow(-3, 10, 0),
      },
      {
        id: SEED_IDS.NOTE_4,
        space_id: SEED_IDS.SP_NOVA,
        title: 'Biên bản họp Kick-off Q4 — Thống nhất phạm vi bàn giao Nova Retail',
        note_kind: 'meeting',
        attached_document_id: SEED_IDS.DOC_5,
        content_json: {
          body: [
            '# Biên bản họp Kick-off Chiến dịch Q4 — Nova Retail',
            '',
            'Thành phần: Chị Lê Thu Hà (Account Director), Team Nội dung & Media.',
            '',
            'Các điểm chốt quan trọng:',
            '- Mọi tài liệu gửi khách hàng phải dùng đúng tên "Nova Retail", không viết tắt "NR" hay viết dính "Novaretail".',
            '- Phần đầu đề xuất luôn có Tóm tắt điều hành (Executive Summary) ngắn gọn 3–5 ý.',
            '- Kiểm tra kỹ bảng chi phí để không để lọt cột giá vốn hay biên lợi nhuận nội bộ sang bản PDF gửi đối tác.',
            '- Chốt gửi bản Proposal v1 qua email cho chị Hà duyệt nội bộ trước khi chuyển khách hàng.',
          ].join('\n'),
        },
        updated_at: offsetIsoFromNow(-1, 17, 45),
        created_at: offsetIsoFromNow(-5, 14, 0),
      },
    ],
    raw_captures: [],
    rules: [
      {
        id: SEED_IDS.RULE_1,
        space_id: SEED_IDS.SP_NCKH,
        stakeholder_id: SEED_IDS.ST_QUAN,
        content:
          'Tuyệt đối không trích dẫn nguồn từ Wikipedia, blog cá nhân hoặc báo mạng phổ thông chưa qua bình duyệt.',
        activity_type: 'Tiểu luận',
        note_type: 'Lỗi trừ điểm',
        severity: 'forbidden',
        check_mode: 'auto',
        scope: 'space',
        visibility: 'private',
        created_at: offsetIsoFromNow(-14, 10, 0),
      },
      {
        id: SEED_IDS.RULE_2,
        space_id: SEED_IDS.SP_NCKH,
        stakeholder_id: SEED_IDS.ST_QUAN,
        content:
          'Bắt buộc đặt tên tệp đúng cú pháp MSSV_HoTen_NCKH301_CuoiKy.pdf và nộp định dạng PDF lên cổng LMS.',
        activity_type: 'Tiểu luận',
        note_type: 'Lỗi trừ điểm',
        severity: 'forbidden',
        check_mode: 'auto',
        scope: 'deliverable',
        visibility: 'private',
        created_at: offsetIsoFromNow(-12, 9, 20),
      },
      {
        id: SEED_IDS.RULE_3,
        space_id: SEED_IDS.SP_NCKH,
        stakeholder_id: SEED_IDS.ST_QUAN,
        content:
          'Không dùng đại từ nhân xưng ngôi thứ nhất ("em", "nhóm em", "tôi") trong bài báo cáo khoa học; chuyển sang "tác giả" hoặc "nhóm nghiên cứu".',
        activity_type: 'Tiểu luận',
        note_type: 'Lỗi trừ điểm',
        severity: 'warning',
        check_mode: 'auto',
        scope: 'space',
        visibility: 'private',
        created_at: offsetIsoFromNow(-10, 15, 0),
      },
      {
        id: SEED_IDS.RULE_4,
        space_id: SEED_IDS.SP_NCKH,
        stakeholder_id: SEED_IDS.ST_QUAN,
        content:
          'Mọi bảng biểu phải có tên bảng đặt phía trên (VD: Bảng 1.1) và ghi rõ dòng "Nguồn:" ở phía dưới bảng.',
        activity_type: 'Tiểu luận',
        note_type: 'Bảng kiểm tra',
        severity: 'warning',
        check_mode: 'auto',
        scope: 'space',
        visibility: 'private',
        created_at: offsetIsoFromNow(-9, 11, 0),
      },
      {
        id: SEED_IDS.RULE_5,
        space_id: SEED_IDS.SP_NCKH,
        stakeholder_id: SEED_IDS.ST_QUAN,
        content:
          'Phần Mở đầu nên nêu rõ tính cấp thiết, mục tiêu nghiên cứu và cấu trúc báo cáo trong khoảng 250–400 từ.',
        activity_type: 'Tiểu luận',
        note_type: 'Mẹo thực thi',
        severity: 'tip',
        check_mode: 'auto',
        scope: 'space',
        visibility: 'private',
        created_at: offsetIsoFromNow(-8, 16, 0),
      },
      {
        id: SEED_IDS.RULE_6,
        space_id: SEED_IDS.SP_NCKH,
        stakeholder_id: SEED_IDS.ST_QUAN,
        content:
          'Kiểm tra trước máy chiếu, cổng HDMI/Type-C và chép bản sao PDF dự phòng vào USB trước giờ bảo vệ 15 phút.',
        activity_type: 'Thuyết trình',
        note_type: 'Bảng kiểm tra',
        severity: 'warning',
        check_mode: 'manual',
        scope: 'space',
        visibility: 'private',
        created_at: offsetIsoFromNow(-7, 8, 30),
      },
      {
        id: SEED_IDS.RULE_7,
        space_id: SEED_IDS.SP_ECON,
        stakeholder_id: SEED_IDS.ST_LAN,
        content:
          'Báo cáo hồi quy bắt buộc kèm bảng kết quả kiểm định VIF (đa cộng tuyến) và kiểm định White (phương sai sai số thay đổi).',
        activity_type: 'Tiểu luận',
        note_type: 'Lỗi trừ điểm',
        severity: 'forbidden',
        check_mode: 'auto',
        scope: 'space',
        visibility: 'private',
        created_at: offsetIsoFromNow(-6, 10, 0),
      },
      {
        id: SEED_IDS.RULE_8,
        space_id: SEED_IDS.SP_NOVA,
        stakeholder_id: SEED_IDS.ST_HA,
        content:
          'Luôn viết đúng tên thương hiệu đối tác là "Nova Retail" (không viết liền "Novaretail" và không viết tắt "NR").',
        activity_type: 'Báo cáo công việc',
        note_type: 'Lỗi trừ điểm',
        severity: 'forbidden',
        check_mode: 'auto',
        scope: 'space',
        visibility: 'private',
        created_at: offsetIsoFromNow(-8, 14, 0),
      },
      {
        id: SEED_IDS.RULE_9,
        space_id: SEED_IDS.SP_NOVA,
        stakeholder_id: SEED_IDS.ST_HA,
        content:
          'Tuyệt đối không để lọt thông tin giá vốn, chi phí nội bộ hoặc biên lợi nhuận (margin) vào tài liệu gửi khách hàng.',
        activity_type: 'Báo cáo công việc',
        note_type: 'Lỗi trừ điểm',
        severity: 'forbidden',
        check_mode: 'auto',
        scope: 'space',
        visibility: 'private',
        created_at: offsetIsoFromNow(-7, 15, 0),
      },
      {
        id: SEED_IDS.RULE_10,
        space_id: SEED_IDS.SP_NOVA,
        stakeholder_id: SEED_IDS.ST_HA,
        content:
          'Mở đầu đề xuất phải có mục Tóm tắt điều hành (Executive Summary) ngắn gọn tối đa 5 gạch đầu dòng.',
        activity_type: 'Báo cáo công việc',
        note_type: 'Bảng kiểm tra',
        severity: 'warning',
        check_mode: 'auto',
        scope: 'space',
        visibility: 'private',
        created_at: offsetIsoFromNow(-6, 11, 30),
      },
      {
        id: SEED_IDS.RULE_11,
        space_id: SEED_IDS.SP_NOVA,
        stakeholder_id: SEED_IDS.ST_HA,
        content:
          'Kiểm tra kỹ danh sách người nhận CC (Account Director & Legal) và xác nhận tệp đính kèm đúng bản v1 trước khi bấm gửi email đối tác.',
        activity_type: 'Báo cáo công việc',
        note_type: 'Bảng kiểm tra',
        severity: 'warning',
        check_mode: 'manual',
        scope: 'deliverable',
        visibility: 'private',
        created_at: offsetIsoFromNow(-5, 16, 0),
      },
    ],
    deliverables: [
      {
        id: SEED_IDS.DEL_1,
        space_id: SEED_IDS.SP_NCKH,
        title: 'Tiểu luận Cuối kỳ NCKH301 — Bản chính thức',
        due_at: offsetIsoFromNow(2, 23, 59),
        channel: 'LMS',
        submission_url: 'https://lms.university.edu.vn/course/nckh301/submit',
        required_format: '.pdf',
        naming_pattern: '^\\d{8}_[A-Za-z]+_NCKH301_CuoiKy\\.pdf$',
        pipeline_stage: 'Đang soạn thảo',
        direction: 'mine',
        proof_url: '',
        proof_note: '',
        created_at: offsetIsoFromNow(-12, 9, 30),
      },
      {
        id: SEED_IDS.DEL_2,
        space_id: SEED_IDS.SP_NCKH,
        title: 'Slide Bảo vệ Đề cương Giữa kỳ — Nhóm 04',
        due_at: offsetIsoFromNow(-4, 17, 0),
        channel: 'LMS',
        submission_url: 'https://lms.university.edu.vn/course/nckh301/midterm',
        required_format: '.pdf',
        naming_pattern: '^Nhom04_NCKH301_GiuaKy\\.pdf$',
        pipeline_stage: 'Đã hoàn thành nộp bài',
        direction: 'mine',
        proof_url: 'https://lms.university.edu.vn/receipt/nckh301-88412',
        proof_note: 'Đã nộp lúc 15:42 — Mã biên nhận LMS #88412 (đã chụp màn hình xác nhận).',
        created_at: offsetIsoFromNow(-20, 10, 0),
      },
      {
        id: SEED_IDS.DEL_3,
        space_id: SEED_IDS.SP_ECON,
        title: 'Bài tập lớn Thực hành Stata — Phân tích hồi quy đa biến',
        due_at: offsetIsoFromNow(5, 22, 0),
        channel: 'LMS',
        submission_url: 'https://lms.university.edu.vn/course/econ204/assignment',
        required_format: '.pdf',
        naming_pattern: '^\\d{8}_ECON204_BTL\\.pdf$',
        pipeline_stage: 'Chưa bắt đầu',
        direction: 'mine',
        proof_url: '',
        proof_note: '',
        created_at: offsetIsoFromNow(-5, 19, 45),
      },
      {
        id: SEED_IDS.DEL_4,
        space_id: SEED_IDS.SP_NOVA,
        title: 'Đề xuất Kế hoạch Truyền thông Q4 — Nova Retail (Bản v1)',
        due_at: offsetIsoFromNow(1, 17, 30),
        channel: 'Email chị Lê Thu Hà (Duyệt nội bộ)',
        submission_url: 'https://drive.google.com/drive/folders/nova-q4-proposals',
        required_format: '.pdf',
        naming_pattern: '^NovaRetail_Proposal_Q4_v\\d+\\.pdf$',
        pipeline_stage: 'Dự thảo (Draft)',
        direction: 'mine',
        proof_url: '',
        proof_note: '',
        is_sensitive: true,
        created_at: offsetIsoFromNow(-5, 15, 0),
      },
      {
        id: SEED_IDS.DEL_5,
        space_id: SEED_IDS.SP_NOVA,
        title: 'Chờ khách hàng phê duyệt Bộ nhận diện Key Visual Q4',
        due_at: offsetIsoFromNow(3, 12, 0),
        channel: 'Slack #proj-nova-q4',
        submission_url: '',
        required_format: '.pdf',
        naming_pattern: '',
        pipeline_stage: 'Đã gửi đối tác',
        direction: 'waiting_for',
        proof_url: 'https://drive.google.com/file/d/nova-kv-sent',
        proof_note: 'Đã gửi bản v2 qua Slack lúc 10:15 hôm qua, đang đợi chị Hà chốt phản hồi.',
        is_sensitive: true,
        created_at: offsetIsoFromNow(-4, 10, 15),
      },
    ],
    document_chunks: [
      {
        id: '88888888-8888-4888-8888-888888888801',
        document_id: SEED_IDS.DOC_1,
        page_number: 1,
        content_snippet:
          'HƯỚNG DẪN ÔN THI CUỐI KỲ & TIÊU CHÍ CHẤM TIỂU LUẬN — MÔN NCKH301. 1. Tỷ trọng điểm cuối kỳ: Tiểu luận nghiên cứu cá nhân chiếm 60% điểm kết thúc học phần.',
      },
      {
        id: '88888888-8888-4888-8888-888888888802',
        document_id: SEED_IDS.DOC_1,
        page_number: 2,
        content_snippet:
          '2. Yêu cầu cấu trúc bài thi cuối kỳ: Mở đầu (250–400 từ nêu tính cấp thiết và mục tiêu), Tổng quan nghiên cứu, Phương pháp nghiên cứu, Kết quả & Bàn luận, Kết luận & Tài liệu tham khảo chuẩn APA 7.',
      },
      {
        id: '88888888-8888-4888-8888-888888888803',
        document_id: SEED_IDS.DOC_1,
        page_number: 4,
        content_snippet:
          '3. Quy định đặt tên tệp nộp LMS: MSSV_HoTen_NCKH301_CuoiKy.pdf (chỉ nhận định dạng PDF). 4. Các lỗi bị trừ trực tiếp 1.0–2.0 điểm: Trích dẫn Wikipedia hoặc blog cá nhân; dùng đại từ ngôi thứ nhất ("em", "tôi", "nhóm em"); bảng biểu thiếu tên bảng ở trên hoặc thiếu dòng "Nguồn:" ở dưới.',
      },
      {
        id: '88888888-8888-4888-8888-888888888804',
        document_id: SEED_IDS.DOC_2,
        page_number: 3,
        content_snippet:
          'SLIDE TUẦN 6: CHUẨN TRÍCH DẪN APA 7. Trích dẫn 1 tác giả: (Nguyễn, 2024). Trích dẫn 2 tác giả: (Trần & Lê, 2023). Trích dẫn từ 3 tác giả trở lên: (Phạm et al., 2025).',
      },
      {
        id: '88888888-8888-4888-8888-888888888805',
        document_id: SEED_IDS.DOC_2,
        page_number: 7,
        content_snippet:
          'Nguồn uy tín theo chuẩn APA 7: Tạp chí khoa học có phản biện (peer-reviewed), sách chuyên khảo, báo cáo Tổng cục Thống kê. Tuyệt đối không trích dẫn Wikipedia. Tỷ lệ trùng lặp Turnitin cho phép tối đa 18%.',
      },
      {
        id: '88888888-8888-4888-8888-888888888806',
        document_id: SEED_IDS.DOC_3,
        page_number: 2,
        content_snippet:
          'ĐỀ CƯƠNG CHI TIẾT HỌC PHẦN NCKH301. Tuần 1–4: Xác định vấn đề nghiên cứu. Tuần 5–8: Thiết kế nghiên cứu và bảo vệ đề cương giữa kỳ. Tuần 14–15: Hoàn thiện báo cáo tiểu luận cuối kỳ và nộp bản PDF lên hệ thống LMS.',
      },
      {
        id: '88888888-8888-4888-8888-888888888807',
        document_id: SEED_IDS.DOC_4,
        page_number: 2,
        content_snippet:
          'ÔN THI CUỐI KỲ KINH TẾ LƯỢNG ỨNG DỤNG (ECON204). Kiểm định đa cộng tuyến: Hệ số phóng đại phương sai VIF > 10 báo hiệu đa cộng tuyến nghiêm trọng. Kiểm định White/Breusch-Pagan cho phương sai sai số thay đổi.',
      },
      {
        id: '88888888-8888-4888-8888-888888888808',
        document_id: SEED_IDS.DOC_5,
        page_number: 1,
        content_snippet:
          'BRIEF CHIẾN DỊCH RA MẮT Q4 — KHÁCH HÀNG: NOVA RETAIL. Tên thương hiệu chuẩn bắt buộc: "Nova Retail" (tuyệt đối không viết dính "Novaretail" hay viết tắt "NR"). Mục tiêu KPI: 45.000 lượt đăng ký thành viên mới.',
      },
      {
        id: '88888888-8888-4888-8888-888888888809',
        document_id: SEED_IDS.DOC_6,
        page_number: 1,
        content_snippet:
          'BẢNG CHIẾT TÍNH NỘI BỘ — KHÔNG GỬI KHÁCH HÀNG. Tổng ngân sách đề xuất: 680.000.000 VNĐ. Giá vốn sản xuất & booking media: 475.000.000 VNĐ. Biên lợi nhuận mục tiêu: 30.1%.',
      },
    ],
    study_packs: [],
    audit_sessions: [],
    audit_items: [],
  };
}

/**
 * First-run Supabase seed: strictly 1 Study Mode + 1 sample Course (NCKH301)
 * and 1 My Work Mode + 1 sample Project (NOVA-Q4) with their related records.
 */
export function createSupabaseFirstRunSeed(ownerId: string = SEED_OWNER_ID): DatabaseState {
  const full = createInitialSeedData(ownerId);
  const keptSpaceIds = new Set<string>([SEED_IDS.SP_NCKH, SEED_IDS.SP_NOVA]);
  const keptStakeholderIds = new Set<string>([SEED_IDS.ST_QUAN, SEED_IDS.ST_HA]);
  const keptDocs = full.documents.filter((doc) => keptSpaceIds.has(doc.space_id));
  const keptDocIds = new Set<string>(keptDocs.map((d) => d.id));
  return {
    workspaces: full.workspaces,
    stakeholders: full.stakeholders.filter((st) => keptStakeholderIds.has(st.id)),
    spaces: full.spaces.filter((sp) => keptSpaceIds.has(sp.id)),
    documents: keptDocs,
    document_chunks: full.document_chunks.filter((c) => keptDocIds.has(c.document_id)),
    study_packs: [],
    notes: full.notes.filter((note) => keptSpaceIds.has(note.space_id)),
    raw_captures: [],
    rules: full.rules.filter((rule) => keptSpaceIds.has(rule.space_id)),
    deliverables: full.deliverables.filter((del) => keptSpaceIds.has(del.space_id)),
    audit_sessions: [],
    audit_items: [],
  };
}
