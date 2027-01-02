import { Modal } from '../../components/Modal';
import type { HealthSyncMergeSummary } from '../../domain/types';
import {
  MiFitnessSyncHub,
  type MiFitnessHubTab,
} from './MiFitnessSyncHub';

export interface MiFitnessSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  initialTab?: MiFitnessHubTab;
  cloudSyncCode?: string;
  activeProfileId?: string;
  onSyncApplied?: (summary: HealthSyncMergeSummary) => void;
}

export function MiFitnessSyncModal({
  isOpen,
  onClose,
  initialTab = 'scale',
  cloudSyncCode,
  activeProfileId,
  onSyncApplied,
}: MiFitnessSyncModalProps) {
  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Mi Fitness & Xiaomi Scale Sync"
    >
      <MiFitnessSyncHub
        initialTab={initialTab}
        cloudSyncCode={cloudSyncCode}
        activeProfileId={activeProfileId}
        onSyncApplied={onSyncApplied}
      />
    </Modal>
  );
}
