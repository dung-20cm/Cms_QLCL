import { FileSpreadsheet, Plus, Users } from "lucide-react";
import {
  btnPrimary,
  btnSecondary,
  ErrorBanner,
  PageHeader,
} from "../../components/ui/PageShell";
import DeleteConfirmModal from "./DeleteConfirmModal";
import ResetPasswordModal from "./ResetPasswordModal";
import FilterBar from "./FilterBar";
import KpiRow from "./KpiRow";
import { useTaiKhoanData } from "./useTaiKhoanData";
import UserFormModal from "./UserFormModal";
import UserTable from "./UserTable";

// Container -- chỉ lo state (qua useTaiKhoanData) + ghép các khối UI
// (KpiRow/FilterBar/UserTable/2 modal) lại với nhau.
export default function TaiKhoan() {
  const t = useTaiKhoanData();
  const {
    isViewOnly,
    error,
    load,
    kpi,
    openCreate,
    exporting,
    handleExportExcel,
    filtered,
  } = t;

  return (
    <div>
      <PageHeader
        icon={<Users size={22} />}
        title="Quản lý tài khoản"
        subtitle="Tạo tài khoản, phân quyền và quản lý người dùng hệ thống 5S (theo sơ đồ phân quyền)"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {/* Xuất đúng danh sách đang lọc; không lọc = toàn bộ. Lãnh đạo (chỉ
                xem) cũng xuất được nên không ẩn theo isViewOnly. */}
            <button
              className={`${btnSecondary} disabled:cursor-not-allowed disabled:opacity-50`}
              onClick={handleExportExcel}
              disabled={exporting || filtered.length === 0}
              title="Xuất danh sách đang lọc ra Excel (không lọc = toàn bộ)"
            >
              <FileSpreadsheet size={15} className="text-emerald-600" />
              {exporting ? "Đang xuất..." : "Xuất Excel"}
            </button>
            {!isViewOnly && (
              <button className={btnPrimary} onClick={openCreate}>
                <Plus size={15} /> Tạo tài khoản
              </button>
            )}
          </div>
        }
      />

      {error && <ErrorBanner message={error} onRetry={load} />}

      <KpiRow kpi={kpi} />

      <FilterBar t={t} />

      <UserTable t={t} />

      {/* ── Modal tạo / sửa ── */}
      <UserFormModal t={t} />

      {/* ── Confirm xoá ── */}
      <DeleteConfirmModal t={t} />

      {/* ── Confirm reset mật khẩu ── */}
      <ResetPasswordModal t={t} />
    </div>
  );
}
