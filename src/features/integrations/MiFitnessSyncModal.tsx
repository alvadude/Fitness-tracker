import { Modal } from '../../components/Modal';
import type { HealthSyncMergeSummary } from '../../domain/types';
import {
  MiFitnessSyncHub,
  type MiFitnessHubMode,
  type MiFitnessHubTab,
} from './MiFitnessSyncHub';

export interface MiFitnessSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: MiFitnessHubTab;
  mode?: MiFitnessHubMode;
  onSyncApplied?: (summary: HealthSyncMergeSummary) => void;
}

export function MiFitnessSyncModal({
  isOpen,
  onClose,
  initialTab = 'report',
  mode = 'both',
  onSyncApplied,
}: MiFitnessSyncModalProps) {
  const title =
    mode === 'report_only'
      ? 'Upload Scale Report'
      : mode === 'watch_only'
        ? 'Mi Fitness Watch Sync'
        : 'Mi Fitness & Scale Report';

  return (
    <Modal isOpen={isOpen} onClose={onClose} title={title}>
      <MiFitnessSyncHub
        initialTab={initialTab}
        mode={mode}
        onSyncApplied={onSyncApplied}
      />
    </Modal>
  );
}
