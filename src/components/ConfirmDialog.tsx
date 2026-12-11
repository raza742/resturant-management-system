import { Modal } from './Modal';

interface ConfirmDialogProps {
  onCancel: () => void;
  onConfirm: () => void;
}

export function ConfirmDialog({ onCancel, onConfirm }: ConfirmDialogProps) {
  return (
    <Modal
      title="Reset all data?"
      subtitle="Local workspace data"
      onClose={onCancel}
      footer={
        <div className="modal-actions">
          <button type="button" className="btn btn-ghost" onClick={onCancel}>
            Keep current data
          </button>
          <button type="button" className="btn btn-danger" onClick={onConfirm}>
            Reset data
          </button>
        </div>
      }
    >
      <p className="dialog-copy">
        This clears everything saved in this browser: open table sessions, kitchen tickets and
        closed bills. The sample menu and the initial table T4 session are restored.
      </p>
      <ul className="dialog-list">
        <li>All tables return to their initial state.</li>
        <li>Order and bill numbering restart from the sample values.</li>
        <li>Nothing is sent to a server — everything stays in local storage.</li>
      </ul>
    </Modal>
  );
}
