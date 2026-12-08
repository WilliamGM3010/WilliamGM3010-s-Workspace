export interface PiiMaskResult {
  maskedText: string;
  maskedCount: number;
  counts: {
    phones: number;
    emails: number;
    ids: number;
    amounts: number;
  };
}

/**
 * Masks Vietnamese phone numbers, email addresses, 9-12 digit personal/bank IDs,
 * and monetary/contract values before sending text to external AI APIs in Work Mode.
 */
export function maskSensitiveData(input: string): PiiMaskResult {
  if (!input) {
    return {
      maskedText: '',
      maskedCount: 0,
      counts: { phones: 0, emails: 0, ids: 0, amounts: 0 },
    };
  }

  const counts = { phones: 0, emails: 0, ids: 0, amounts: 0 };
  let masked = input;

  // 1. Emails
  masked = masked.replace(
    /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/g,
    () => {
      counts.emails += 1;
      return '[EMAIL_ĐÃ_ẨN]';
    }
  );

  // 2. Monetary / contract values (VNĐ, VND, đ, triệu, tỷ, USD, $)
  masked = masked.replace(
    /(?:\$\s*\d[\d,.]*(?:\s*(?:k|m|b|million|billion))?|\b\d[\d.,]*\s*(?:VNĐ|VND|vnđ|vnd|USD|usd|triệu(?:\s*đồng)?|tỷ(?:\s*đồng)?|tỉ(?:\s*đồng)?|đồng|đ)\b)/g,
    () => {
      counts.amounts += 1;
      return '[GIÁ_TRỊ_ĐÃ_ẨN]';
    }
  );

  // 3. Vietnamese phone numbers (+84 / 84 / 03x, 05x, 07x, 08x, 09x)
  masked = masked.replace(
    /(?<!\d)(?:\+84|0)(?:3|5|7|8|9)\d(?:[\s.-]?\d){7,8}(?!\d)/g,
    () => {
      counts.phones += 1;
      return '[SĐT_ĐÃ_ẨN]';
    }
  );

  // 4. 9-12 digit standalone numeric identifiers (CCCD/CMND/Bank accounts)
  masked = masked.replace(/(?<!\d)\d{9,12}(?!\d)/g, () => {
    counts.ids += 1;
    return '[SỐ_ĐỊNH_DANH_ĐÃ_ẨN]';
  });

  const maskedCount = counts.phones + counts.emails + counts.ids + counts.amounts;
  return { maskedText: masked, maskedCount, counts };
}
