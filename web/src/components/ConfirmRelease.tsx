import { useEffect } from 'react';

type Props = {
  branch: string;
  onCancel: () => void;
  onConfirm: () => void;
};

export function ConfirmRelease({ branch, onCancel, onConfirm }: Props) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onCancel();
      }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);

  return (
    <div className="dialog-backdrop">
      <div className="dialog" role="dialog" aria-modal="true" aria-labelledby="confirm-release-title">
        <h2 id="confirm-release-title">Upload Play internal draft?</h2>
        <p>
          This uploads the prod app from branch <strong>{branch}</strong> to the Play internal track as a draft.
        </p>
        <div className="dialog-actions">
          <button type="button" className="button" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="button primary" onClick={onConfirm}>
            Upload
          </button>
        </div>
      </div>
    </div>
  );
}
