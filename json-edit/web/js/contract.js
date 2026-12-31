// Shared audience validation contract (tested against the Python fixture).

const SEXES = new Set(["all", "male", "female"]);

export function validateAudienceCondition(condition) {
  const ageMin = condition.age_min ?? 0;
  const ageMax = condition.age_max ?? 120;
  const sex = String(condition.sex ?? "all").toLowerCase();
  const rate = condition.daily_visit_rate ?? 1.0;
  if (!Number.isInteger(ageMin) || !Number.isInteger(ageMax)) {
    return "年齢は 0〜120 の整数で、下限 ≤ 上限 にしてください";
  }
  if (ageMin < 0 || ageMax > 120 || ageMin > ageMax) {
    return "年齢は 0〜120 の整数で、下限 ≤ 上限 にしてください";
  }
  if (!SEXES.has(sex)) {
    return "性別は all / male / female のいずれかにしてください";
  }
  if (typeof rate !== "number" || !Number.isFinite(rate) || rate < 0 || rate > 1) {
    return "日次来店率は 0〜1 の範囲にしてください";
  }
  return null;
}

export function parseAudienceContract(input) {
  let items;
  if (input == null) {
    items = [{}];
  } else if (Array.isArray(input)) {
    items = input;
  } else if (typeof input === "object") {
    items = Array.isArray(input.conditions) ? input.conditions : [input];
  } else {
    return { ok: false, error: "audience must be an object, list, or conditions wrapper" };
  }
  if (!items.length) {
    return { ok: false, error: "audience needs at least one condition" };
  }
  const conditions = [];
  for (const item of items) {
    if (!item || typeof item !== "object" || Array.isArray(item)) {
      return { ok: false, error: "audience condition must be an object" };
    }
    const error = validateAudienceCondition(item);
    if (error) return { ok: false, error };
    conditions.push({
      age_min: item.age_min ?? 0,
      age_max: item.age_max ?? 120,
      sex: String(item.sex ?? "all").toLowerCase(),
      daily_visit_rate: item.daily_visit_rate ?? 1.0,
    });
  }
  return { ok: true, conditions };
}
