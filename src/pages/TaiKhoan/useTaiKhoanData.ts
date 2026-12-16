// Toàn bộ state + dữ liệu tính toán của trang Quản lý tài khoản (danh sách,
// bộ lọc, phân trang, modal tạo/sửa + gợi ý tên đăng nhập, xoá...) -- tách
// khỏi index.tsx để component container chỉ còn lo render.
import { useCallback, useEffect, useMemo, useState } from "react";
import { useAppDispatch, useAppSelector } from "../../app/hooks";
import { useCatalog } from "../../components/ui/PageShell";
import { usePagination } from "../../components/ui/Pagination";
import { PERMISSION } from "../../features/auth/permissions";
import { useHasPermission, useIsViewOnly } from "../../features/auth/usePermission";
import {
  createUpdateUser,
  deleteUser,
  fetchRoleList,
  fetchUserListFull,
  resetUserPassword,
} from "../../features/qlcl/api";
import { loadCatalog } from "../../features/qlcl/catalogSlice";
import type { Role, UserFull } from "../../features/qlcl/types";
import {
  ExcelJS,
  downloadWorkbook,
  styleDataRow,
  styleHeaderRow,
} from "../../features/qlcl/excelExport";
import { useToast } from "../../features/ui/useToast";
import { emptyForm, ROLE_SLUGS_ONLY_ADMIN_CAN_ASSIGN } from "./constants";
import {
  buildUsername,
  type EditOrigin,
  formatNgayTao,
  isoToVn,
  ngayTaoIso,
  rebuildUsernameOnEdit,
  resolveUsernameDup,
  validateForm,
} from "./helpers";
import type { FormErrors, FormState } from "./types";

export function useTaiKhoanData() {
  const { khoaList } = useCatalog();
  const currentUser = useAppSelector((s) => s.auth.user);
  const dispatch = useAppDispatch();
  // Trang này giờ có 3 đối tượng truy cập (xem PERM_QUAN_LY_TAI_KHOAN trong
  // App.tsx): Admin (TAO_TAI_KHOAN, toàn quyền mọi khoa), Trưởng khoa
  // (TAO_TAI_KHOAN_NHAN_VIEN, chỉ CRUD trong khoa/phòng mình), và Lãnh đạo
  // (XEM_TOAN_QUYEN_BAO_CAO_LICH, chỉ xem mọi khoa — không CRUD).
  // LƯU Ý: Admin trong sơ đồ phân quyền giữ HỢP của mọi role (xem
  // seedRolePermission.js) nên Admin CŨNG giữ TAO_TAI_KHOAN_NHAN_VIEN --
  // không thể chỉ check "có quyền này" để suy ra Trưởng khoa, phải loại trừ
  // thêm trường hợp có luôn TAO_TAI_KHOAN (Admin) mới đúng là Trưởng khoa.
  // Gọi cả 2 hook KHÔNG ĐIỀU KIỆN (tránh vi phạm rules-of-hooks nếu viết
  // `A && !B` -- B sẽ bị bỏ qua khi A false) rồi mới suy ra isScopedManager.
  const hasTaoTaiKhoanNhanVien = useHasPermission(
    PERMISSION.TAO_TAI_KHOAN_NHAN_VIEN,
  );
  const hasTaoTaiKhoan = useHasPermission(PERMISSION.TAO_TAI_KHOAN);
  const isScopedManager = hasTaoTaiKhoanNhanVien && !hasTaoTaiKhoan;
  const isViewOnly = useIsViewOnly();
  const toast = useToast();

  const [rows, setRows] = useState<UserFull[]>([]);
  const [roles, setRoles] = useState<Role[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // filter
  const [fName, setFName] = useState("");
  const [fRole, setFRole] = useState("");
  // Chỉ Admin (không scoped theo 1 khoa cố định) mới cần lọc theo khoa/phòng
  // -- Trưởng khoa vào trang này đã luôn chỉ thấy đúng khoa của mình rồi.
  const [fKhoa, setFKhoa] = useState<number | "">("");
  // Lọc theo ngày tạo (chuỗi ISO yyyy-mm-dd từ DateInput, "" = không giới hạn)
  const [fTuNgay, setFTuNgay] = useState("");
  const [fDenNgay, setFDenNgay] = useState("");
  const [exporting, setExporting] = useState(false);

  // modal form
  const [form, setForm] = useState<FormState | null>(null);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FormErrors>({});
  const [saving, setSaving] = useState(false);
  // true khi người dùng đã tự sửa tên đăng nhập → ngừng tự gợi ý theo họ tên
  const [usernameTouched, setUsernameTouched] = useState(false);
  // Giá trị gốc lúc mở form sửa -- làm mốc để tự đổi tên đăng nhập khi đổi
  // họ tên / khoa (xem rebuildUsernameOnEdit). null khi đang tạo mới.
  const [editOrigin, setEditOrigin] = useState<EditOrigin | null>(null);

  // delete confirm
  const [deleting, setDeleting] = useState<UserFull | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // reset mật khẩu confirm
  const [resetting, setResetting] = useState<UserFull | null>(null);
  const [resetBusy, setResetBusy] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    Promise.all([
      // Không truyền page/limit -> backend trả TOÀN BỘ tài khoản (trước đây
      // giới hạn 500), để bộ lọc và xuất Excel "không lọc gì" ra đủ danh sách.
      fetchUserListFull(),
      fetchRoleList().catch(() => ({ rows: [] as Role[], total: 0 })),
    ])
      .then(([u, r]) => {
        setRows(u.rows);
        setRoles(r.rows);
      })
      .catch((err) =>
        setError(
          err instanceof Error
            ? err.message
            : "Không tải được danh sách tài khoản",
        ),
      )
      .finally(() => setLoading(false));
  }, []);

  useEffect(load, [load]);

  const filtered = useMemo(
    () =>
      rows.filter((u) => {
        if (
          fName &&
          !`${u.username} ${u.email || ""}`
            .toLowerCase()
            .includes(fName.toLowerCase())
        )
          return false;
        if (fRole && u.user_role?.role?.slug !== fRole) return false;
        if (fKhoa !== "" && u.khoa_id !== fKhoa) return false;
        if (fTuNgay || fDenNgay) {
          const ngay = ngayTaoIso(u.createdAt);
          if (!ngay) return false;
          if (fTuNgay && ngay < fTuNgay) return false;
          if (fDenNgay && ngay > fDenNgay) return false;
        }
        return true;
      }),
    [rows, fName, fRole, fKhoa, fTuNgay, fDenNgay],
  );

  const {
    page,
    setPage,
    totalPages,
    pageItems: pagedRows,
    pageSize,
    totalItems,
  } = usePagination(filtered, { resetKey: `${fName}|${fRole}|${fKhoa}|${fTuNgay}|${fDenNgay}`,
  });

  // Trưởng khoa không được gán role admin/phong-qlcl (khớp guard ở backend)
  const assignableRoles = useMemo(
    () =>
      isScopedManager
        ? roles.filter(
            (r) => !ROLE_SLUGS_ONLY_ADMIN_CAN_ASSIGN.includes(r.slug),
          )
        : roles,
    [roles, isScopedManager],
  );

  const kpi = useMemo(() => {
    const byRole = new Map<string, number>();
    for (const u of rows) {
      const slug = u.user_role?.role?.slug || "chua-gan";
      byRole.set(slug, (byRole.get(slug) || 0) + 1);
    }
    return {
      total: rows.length,
      active: rows.filter((u) => u.status === 1).length,
      admin: byRole.get("admin") || 0,
      chuaGan: byRole.get("chua-gan") || 0,
    };
  }, [rows]);

  // Tên đăng nhập gợi ý theo họ tên + khoa (chừng nào chưa tự gõ tay), CHƯA xét
  // trùng: tạo mới -> buildUsername; sửa -> rebuildUsernameOnEdit. undefined = không tự gợi ý.
  function wantedUsername(
    id: number | undefined,
    hoTen: string,
    khoaId: number | "",
  ): string | undefined {
    if (usernameTouched) return undefined;
    if (!id) return buildUsername(hoTen, khoaId, khoaList);
    if (editOrigin) return rebuildUsernameOnEdit(editOrigin, hoTen, khoaId, khoaList);
    return undefined;
  }

  // Gợi ý đã xử lý trùng tên: trùng người khác -> thêm đuôi A,B,C... (xem
  // resolveUsernameDup). Sửa mà tên không đổi thì giữ nguyên, không đánh đuôi.
  function autoUsername(
    id: number | undefined,
    hoTen: string,
    khoaId: number | "",
  ): string | undefined {
    const wanted = wantedUsername(id, hoTen, khoaId);
    if (wanted === undefined) return undefined;
    if (id && editOrigin && wanted === editOrigin.username) return wanted;
    return resolveUsernameDup(wanted, rows, id).username;
  }

  // Xem trước: tài khoản cũ nào sẽ bị đổi tên khi lưu (chỉ khi trùng tên)
  const usernameDup = useMemo(() => {
    if (!form) return null;
    const wanted = wantedUsername(form.id, form.email, form.khoa_id);
    if (!wanted) return null;
    if (form.id && editOrigin && wanted === editOrigin.username) return null;
    const r = resolveUsernameDup(wanted, rows, form.id);
    return r.username === wanted ? null : r;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- wantedUsername chỉ phụ thuộc các giá trị đã liệt kê
  }, [form, rows, usernameTouched, editOrigin, khoaList]);

  function openCreate() {
    setFormError(null);
    setFieldErrors({});
    setUsernameTouched(false);
    setEditOrigin(null);
    setForm({
      ...emptyForm,
      // Trưởng khoa chỉ tạo được tài khoản trong khoa/phòng của chính mình
      khoa_id: isScopedManager ? (currentUser?.khoa_id ?? "") : "",
    });
  }

  function openEdit(u: UserFull) {
    setFormError(null);
    setFieldErrors({});
    // Sửa: tên đăng nhập tự đổi theo họ tên / khoa mới (rebuildUsernameOnEdit),
    // cho tới khi người dùng tự gõ vào ô tên đăng nhập.
    setUsernameTouched(false);
    setEditOrigin({
      username: u.username,
      email: u.email || "",
      khoa_id: u.khoa_id ?? "",
    });
    setForm({
      id: u.id,
      username: u.username,
      email: u.email || "",
      mobile: u.mobile || "",
      khoa_id: u.khoa_id ?? "",
      role_id: u.user_role?.role_id ?? "",
      status: u.status,
    });
  }

  async function handleSubmit() {
    if (!form) return;
    const errs = validateForm(form);
    setFieldErrors(errs);
    if (Object.keys(errs).length > 0) {
      setFormError("Vui lòng điền đầy đủ các trường bắt buộc (*)");
      return;
    }

    setSaving(true);
    setFormError(null);
    try {
      // Tên đăng nhập tự gợi ý -> gửi bản gốc (chưa đánh đuôi) kèm cờ auto_username
      // để backend quyết định đuôi A,B,C và đổi tên tài khoản cũ cho đúng.
      const wanted = wantedUsername(form.id, form.email, form.khoa_id);
      const useAuto =
        wanted !== undefined &&
        (!form.id || !editOrigin || wanted !== editOrigin.username);
      const sendUsername = useAuto ? wanted : form.username.trim();
      const saved = await createUpdateUser({
        id: form.id,
        username: sendUsername,
        ...(useAuto ? { auto_username: true } : {}),
        // Tạo mới: mật khẩu mặc định = tên đăng nhập (người dùng tự đổi sau ở
        // ChangePasswordModal). Sửa: không gửi password -- backend tự đặt mật
        // khẩu = tên đăng nhập mới nếu tên đăng nhập đổi, ngược lại giữ mật khẩu cũ.
        ...(form.id ? {} : { password: sendUsername }),
        email: form.email.trim() || null,
        mobile: form.mobile.trim() || null,
        khoa_id: form.khoa_id === "" ? null : Number(form.khoa_id),
        role_id: Number(form.role_id),
        status: form.status,
      });
      const wasEdit = !!form.id;
      const finalUsername = saved?.username || form.username.trim();
      const renamedTo =
        wasEdit && editOrigin && finalUsername !== editOrigin.username
          ? finalUsername
          : null;
      const other = saved?.renamed_other;
      setForm(null);
      load();
      // Danh mục dùng chung (catalog.users) không tự làm mới -- các trang khác
      // (Lịch đánh giá, Tiến độ KP, Bảng kiểm...) đang cache danh sách cán bộ
      // này, nếu không ép tải lại thì tài khoản vừa tạo/sửa sẽ không xuất hiện
      // ở các ô chọn người cho tới khi tải lại cả trang.
      dispatch(loadCatalog());
      const base = renamedTo
        ? `Đã lưu! Tên đăng nhập và mật khẩu mới: ${renamedTo}`
        : wasEdit
          ? "Đã lưu thay đổi tài khoản!"
          : `Đã tạo tài khoản mới: ${finalUsername}`;
      toast.success(
        other
          ? `${base}. Tài khoản trùng tên cũ đã đổi ${other.from} → ${other.to} (mật khẩu = ${other.to}), hãy báo lại cho người đó.`
          : base,
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Lưu thất bại, vui lòng thử lại!";
      setFormError(msg);
      toast.error(msg);
    } finally {
      setSaving(false);
    }
  }

  function resetFilters() {
    setFName("");
    setFRole("");
    setFKhoa("");
    setFTuNgay("");
    setFDenNgay("");
  }

  // Xuất Excel đúng danh sách đang lọc; không lọc gì = toàn bộ tài khoản
  // (trong phạm vi được xem -- Trưởng khoa chỉ nhận khoa mình từ backend).
  async function handleExportExcel() {
    if (filtered.length === 0) {
      toast.error("Không có tài khoản nào để xuất.");
      return;
    }
    setExporting(true);
    try {
      const wb = new ExcelJS.Workbook();
      const ws = wb.addWorksheet("Tài khoản");
      ws.columns = [
        { key: "stt", width: 6 },
        { key: "hoTen", width: 28 },
        { key: "username", width: 24 },
        { key: "khoa", width: 34 },
        { key: "quyen", width: 30 },
        { key: "sdt", width: 15 },
        { key: "trangThai", width: 14 },
        { key: "ngayTao", width: 13 },
      ];
      const nCols = 8;

      ws.mergeCells(1, 1, 1, nCols);
      const title = ws.getCell(1, 1);
      title.value = "DANH SÁCH TÀI KHOẢN HỆ THỐNG 5S";
      title.font = { bold: true, size: 15 };
      title.alignment = { horizontal: "center", vertical: "middle" };
      ws.getRow(1).height = 24;

      const dk: string[] = [];
      if (fName.trim()) dk.push(`Từ khoá: "${fName.trim()}"`);
      if (fRole)
        dk.push(`Quyền: ${roles.find((r) => r.slug === fRole)?.name || fRole}`);
      if (fKhoa !== "")
        dk.push(
          `Khoa/Phòng: ${khoaList.find((k) => k.id === fKhoa)?.ten_khoa || fKhoa}`,
        );
      if (fTuNgay || fDenNgay)
        dk.push(
          `Ngày tạo: ${fTuNgay ? isoToVn(fTuNgay) : "…"} → ${fDenNgay ? isoToVn(fDenNgay) : "…"}`,
        );
      ws.mergeCells(2, 1, 2, nCols);
      const sub = ws.getCell(2, 1);
      sub.value =
        (dk.length ? `Điều kiện lọc: ${dk.join("; ")}` : "Toàn bộ tài khoản") +
        ` — Tổng: ${filtered.length} tài khoản — Xuất ngày ${formatNgayTao(new Date().toISOString())}`;
      sub.font = { italic: true, size: 10, color: { argb: "FF555555" } };
      sub.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
      ws.getRow(2).height = 30;
      ws.addRow([]);

      const header = ws.addRow([
        "STT",
        "Họ và tên",
        "Tên đăng nhập",
        "Khoa / Phòng",
        "Quyền",
        "Số điện thoại",
        "Trạng thái",
        "Ngày tạo",
      ]);
      styleHeaderRow(header);
      ws.views = [{ state: "frozen", ySplit: header.number }];

      filtered.forEach((u, idx) => {
        const row = ws.addRow({
          stt: idx + 1,
          hoTen: u.email || "",
          username: u.username,
          khoa: u.khoa?.ten_khoa || "",
          quyen: u.user_role?.role?.name || "Chưa gán quyền",
          sdt: u.mobile || "",
          trangThai: u.status === 1 ? "Hoạt động" : "Đã khoá",
          ngayTao: formatNgayTao(u.createdAt),
        });
        styleDataRow(row, idx, ["stt", "sdt", "trangThai", "ngayTao"]);
      });

      const stamp = ngayTaoIso(new Date().toISOString()).replace(/-/g, "");
      await downloadWorkbook(wb, `DanhSachTaiKhoan_${stamp}.xlsx`);
      toast.success(`Đã xuất ${filtered.length} tài khoản ra Excel!`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Xuất Excel thất bại!");
    } finally {
      setExporting(false);
    }
  }

  async function handleResetPassword() {
    if (!resetting) return;
    setResetBusy(true);
    try {
      await resetUserPassword(resetting.id);
      toast.success(
        `Đã reset mật khẩu! Mật khẩu mới của ${resetting.username} là: ${resetting.username}`,
      );
      setResetting(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Reset mật khẩu thất bại!");
    } finally {
      setResetBusy(false);
    }
  }

  async function handleDelete() {
    if (!deleting) return;
    setDeleteBusy(true);
    try {
      await deleteUser(deleting.id);
      setDeleting(null);
      load();
      dispatch(loadCatalog());
      toast.success("Đã xoá tài khoản!");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Xoá thất bại!";
      setError(msg);
      setDeleting(null);
      toast.error(msg);
    } finally {
      setDeleteBusy(false);
    }
  }

  return {
    khoaList,
    currentUser,
    isScopedManager,
    isViewOnly,
    rows,
    roles,
    loading,
    error,
    load,
    fName,
    setFName,
    fRole,
    setFRole,
    fKhoa,
    setFKhoa,
    fTuNgay,
    setFTuNgay,
    fDenNgay,
    setFDenNgay,
    resetFilters,
    exporting,
    handleExportExcel,
    editOrigin,
    filtered,
    page,
    setPage,
    totalPages,
    pagedRows,
    pageSize,
    totalItems,
    assignableRoles,
    kpi,
    form,
    setForm,
    formError,
    fieldErrors,
    setFieldErrors,
    saving,
    usernameTouched,
    setUsernameTouched,
    autoUsername,
    usernameDup,
    deleting,
    setDeleting,
    deleteBusy,
    resetting,
    setResetting,
    resetBusy,
    handleResetPassword,
    openCreate,
    openEdit,
    handleSubmit,
    handleDelete,
  };
}

export type TaiKhoanData = ReturnType<typeof useTaiKhoanData>;
