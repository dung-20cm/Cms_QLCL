import type { Khoa, UserFull } from "../../features/qlcl/types";
import type { FormErrors, FormState } from "./types";

// Bỏ dấu tiếng Việt (kể cả đ/Đ không tự tách dấu qua NFD)
export function removeVietnameseTones(str: string): string {
  return str
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/đ/g, "d")
    .replace(/Đ/g, "D");
}

// Gợi ý tên đăng nhập từ họ tên: tên chính (từ cuối) + ký tự đầu các từ trước đó
// VD: "Phan Thu Phương" -> "phuongpt" ; "Lương Thị Mai Anh" -> "anhltm"
export function suggestUsername(fullName: string): string {
  const words = fullName.trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "";
  const ten = removeVietnameseTones(words[words.length - 1]).toLowerCase();
  const initials = words
    .slice(0, -1)
    .map((w) => removeVietnameseTones(w).toLowerCase().charAt(0))
    .join("");
  return `${ten}${initials}`.replace(/[^a-z0-9]/g, "");
}

// Ký tự viết tắt khoa/phòng (chữ cái đầu mỗi từ) để làm hậu tố tên đăng nhập
// VD: "Phòng Công nghệ thông tin" -> "pcntt"
export function suggestKhoaSuffix(tenKhoa: string): string {
  return tenKhoa
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => removeVietnameseTones(w).toLowerCase().charAt(0))
    .join("")
    .replace(/[^a-z0-9]/g, "");
}

// Tên đăng nhập gợi ý = họ tên + hậu tố khoa/phòng (nếu đã chọn khoa)
// VD: "Phan Thu Phương" + "Phòng Công nghệ thông tin" -> "phuongpt-pcntt"
export function buildUsername(
  hoTen: string,
  khoaId: number | "",
  khoaList: Khoa[],
): string {
  const base = suggestUsername(hoTen);
  const khoa = khoaId === "" ? undefined : khoaList.find((k) => k.id === khoaId);
  if (!base || !khoa) return base;
  const suffix = suggestKhoaSuffix(khoa.ten_khoa);
  return suffix ? `${base}-${suffix}` : base;
}

// Tách tên đăng nhập có sẵn thành phần tên + hậu tố khoa (sau dấu "-" cuối).
// VD: "dunglt-pcntt" -> { base: "dunglt", suffix: "pcntt" } ; "dunglt" -> { base: "dunglt", suffix: "" }
export function splitUsername(username: string): { base: string; suffix: string } {
  const u = username.trim();
  const i = u.lastIndexOf("-");
  if (i <= 0) return { base: u, suffix: "" };
  return { base: u.slice(0, i), suffix: u.slice(i + 1) };
}

// "dungltB" -> "dunglt" (bỏ 1 chữ cái HOA cuối do hệ thống đánh khi trùng tên)
export function stripDupLetter(base: string): string {
  return /^[a-z0-9]+[A-Z]$/.test(base) ? base.slice(0, -1) : base;
}

export interface UsernameDup {
  username: string; // tên đăng nhập cuối cùng cho tài khoản đang tạo/sửa
  rename: { from: string; to: string } | null; // tài khoản cũ sẽ bị đổi tên
}

// Khi tên đăng nhập gợi ý (VD "dunglt-pcntt") đã có người dùng (cùng tên + cùng
// khoa/phòng): người tạo trước đổi thành "dungltA-pcntt", người mới nhận chữ cái
// kế tiếp chưa dùng ("dungltB-pcntt", C, D...). PHẢI khớp resolveAutoUsername()
// ở backend (server_qlcl/service/user.service.js) -- backend mới là nơi quyết định
// cuối cùng, hàm này chỉ để xem trước trên form.
export function resolveUsernameDup(
  wanted: string,
  users: Pick<UserFull, "id" | "username">[],
  excludeId?: number,
): UsernameDup {
  const i = wanted.lastIndexOf("-");
  const base = i > 0 ? wanted.slice(0, i) : wanted;
  const suffix = i > 0 ? wanted.slice(i) : "";
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^${esc(base)}([A-Za-z])?${esc(suffix)}$`, "i");
  const used = new Set<string>();
  let plain: string | null = null;
  let any = false;
  for (const u of users) {
    if (u.id === excludeId) continue;
    const m = re.exec(u.username);
    if (!m) continue;
    any = true;
    if (m[1]) used.add(m[1].toUpperCase());
    else plain = u.username;
  }
  if (!any) return { username: wanted, rename: null };
  const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  const next = () => {
    const c = [...LETTERS].find((x) => !used.has(x));
    if (!c) return "";
    used.add(c);
    return c;
  };
  const rename = plain ? { from: plain, to: `${base}${next()}${suffix}` } : null;
  return { username: `${base}${next()}${suffix}`, rename };
}

// Thông tin gốc của tài khoản lúc mở form sửa — làm mốc để tính lại tên đăng nhập
export interface EditOrigin {
  username: string;
  email: string;
  khoa_id: number | "";
}

// Sửa tài khoản: tự đổi tên đăng nhập theo họ tên / khoa mới.
// - Đổi họ tên  -> thay phần tên, giữ hậu tố: "dunglt"       -> "dunglv"
// - Đổi khoa    -> thay hậu tố, giữ phần tên: "dunglt-pcntt" -> "dunglt-kd"
// Chỉ phần nào thực sự thay đổi so với lúc mở form mới được tính lại, nên tài
// khoản có tên đăng nhập đặt tay vẫn giữ nguyên phần còn lại. Đổi ngược về giá
// trị cũ thì tên đăng nhập cũng trở về như cũ.
export function rebuildUsernameOnEdit(
  origin: EditOrigin,
  hoTen: string,
  khoaId: number | "",
  khoaList: Khoa[],
): string {
  const { base: oldBase, suffix: oldSuffix } = splitUsername(origin.username);
  const nameChanged = hoTen.trim() !== origin.email.trim();
  const khoaChanged = khoaId !== origin.khoa_id;
  if (!nameChanged && !khoaChanged) return origin.username;

  // Đuôi chữ cái chống trùng (dungltB) chỉ gắn với cặp tên+khoa cũ -- bỏ đi khi
  // đổi sang khoa khác để tính lại từ đầu ("dungltB-pcntt" -> "dunglt-kd").
  const oldBaseClean = khoaChanged ? stripDupLetter(oldBase) : oldBase;
  const base = nameChanged ? suggestUsername(hoTen) || oldBaseClean : oldBaseClean;
  let suffix = oldSuffix;
  if (khoaChanged) {
    const khoa = khoaId === "" ? undefined : khoaList.find((k) => k.id === khoaId);
    suffix = khoa ? suggestKhoaSuffix(khoa.ten_khoa) : "";
  }
  return suffix ? `${base}-${suffix}` : base;
}

// Ngày tạo dạng dd/mm/yyyy theo giờ máy người dùng
export function formatNgayTao(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const dd = String(d.getDate()).padStart(2, "0");
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  return `${dd}/${mm}/${d.getFullYear()}`;
}

// Ngày tạo dạng yyyy-mm-dd (giờ địa phương) để so với ô Từ ngày / Đến ngày
export function ngayTaoIso(iso?: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  return `${d.getFullYear()}-${mm}-${dd}`;
}

// "2026-11-05" -> "05/11/2026"
export function isoToVn(iso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}/${m[2]}/${m[1]}` : iso;
}

// Validate các trường bắt buộc — không cho để trống
export function validateForm(f: FormState): FormErrors {
  const errs: FormErrors = {};
  if (!f.email.trim()) errs.email = "Vui lòng nhập họ và tên";
  if (!f.username.trim()) errs.username = "Vui lòng nhập tên đăng nhập";
  if (f.khoa_id === "") errs.khoa_id = "Vui lòng chọn khoa/phòng";
  if (f.role_id === "") errs.role_id = "Vui lòng chọn quyền (role)";
  return errs;
}
