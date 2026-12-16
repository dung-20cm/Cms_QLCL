import { KeyRound } from "lucide-react";
import { btnPrimary, btnSecondary, Modal } from "../../components/ui/PageShell";
import type { TaiKhoanData } from "./useTaiKhoanData";

// Xác nhận reset mật khẩu (người dùng quên mật khẩu): mật khẩu mới = tên đăng nhập
export default function ResetPasswordModal({ t }: { t: TaiKhoanData }) {
  const { resetting, setResetting, resetBusy, handleResetPassword } = t;
  const detail = [resetting?.email, resetting?.khoa?.ten_khoa]
    .filter(Boolean)
    .join(" — ");

  return (
    <Modal
      open={!!resetting}
      title="Reset mật khẩu"
      onClose={() => setResetting(null)}
      footer={
        <>
          <button className={btnSecondary} onClick={() => setResetting(null)}>
            Huỷ
          </button>
          <button
            className={btnPrimary}
            disabled={resetBusy}
            onClick={handleResetPassword}
          >
            <KeyRound size={14} />{" "}
            {resetBusy ? "Đang reset..." : "Reset mật khẩu"}
          </button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-gray-600 dark:text-gray-300">
        <p>
          Reset mật khẩu cho tài khoản <b>{resetting?.username}</b>
          {detail ? ` (${detail})` : ""}?
        </p>
        <p className="flex items-start gap-2 rounded-xl border border-sky-200 bg-sky-50 px-3 py-2 text-xs text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-300">
          <KeyRound size={14} className="mt-0.5 shrink-0" />
          <span>
            Mật khẩu mới sẽ <b>trùng với tên đăng nhập</b>:{" "}
            <b className="font-mono">{resetting?.username}</b>. Mật khẩu cũ sẽ
            không dùng được nữa. Hãy nhắc người dùng đổi mật khẩu sau khi đăng
            nhập.
          </span>
        </p>
      </div>
    </Modal>
  );
}
