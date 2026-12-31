import styles from './StartScreen.module.css';

interface StartScreenProps {
  readonly isReadOnlyConversation: boolean;
  readonly onOpen: () => void;
  readonly onOpenTemplates: () => void;
}

/** Minimal drafting-sheet outline for opening an existing DXF file. */
function DxfFileIllustration() {
  return (
    <svg
      aria-hidden="true"
      className={styles.illustration}
      viewBox="0 0 180 88"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M58 10 H108 L124 26 V78 H58 Z"
        className={styles.pieceFill}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path d="M108 10 V26 H124" className={styles.pieceStroke} strokeWidth="1.25" strokeLinejoin="round" />
      <path
        d="M72 36 C78 44 86 44 90 36 L104 42 C98 50 98 58 104 64 H72 Z"
        className={styles.pieceStroke}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path d="M84 44 V60" className={styles.grainline} strokeWidth="1" strokeDasharray="3 2.5" />
    </svg>
  );
}

/** Minimal front, back, and sleeve garment pattern pieces for starting from a template. */
function GarmentPatternIllustration() {
  return (
    <svg
      aria-hidden="true"
      className={styles.illustration}
      viewBox="0 0 180 88"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      {/* Front bodice */}
      <path
        d="M18 22 C24 28 32 28 36 16 L54 22 C48 32 48 44 56 50 L54 78 H18 Z"
        className={styles.pieceFill}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path d="M32 34 V68" className={styles.grainline} strokeWidth="1" strokeDasharray="3 2.5" />
      <path d="M30 37 L32 34 L34 37 M30 65 L32 68 L34 65" className={styles.grainline} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />

      {/* Back bodice */}
      <path
        d="M72 16 C79 20 86 20 92 14 L109 21 C104 31 104 44 111 50 L109 78 H72 Z"
        className={styles.pieceFill}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path d="M87 30 V68" className={styles.grainline} strokeWidth="1" strokeDasharray="3 2.5" />
      <path d="M85 33 L87 30 L89 33 M85 65 L87 68 L89 65" className={styles.grainline} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />

      {/* Sleeve */}
      <path
        d="M126 36 C133 16 155 16 162 36 L156 76 H132 Z"
        className={styles.pieceFill}
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
      <path d="M144 26 V68" className={styles.grainline} strokeWidth="1" strokeDasharray="3 2.5" />
      <path d="M142 29 L144 26 L146 29 M142 65 L144 68 L146 65" className={styles.grainline} strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function StartScreen({ isReadOnlyConversation, onOpen, onOpenTemplates }: StartScreenProps) {
  return (
    <div className={styles.overlay}>
      <section className={styles.card} aria-label="시작 화면">
        <div className={styles.heading}>
          {isReadOnlyConversation && (
            <p className={styles.readOnlyNote}>열린 파일이 없어 이전 대화를 읽기 전용으로 보고 있습니다.</p>
          )}
          <p className={styles.summary}>패턴을 열고, 고칠 부분을 묻고, 해결안을 골라 저장하세요.</p>
        </div>
        <div className={styles.actions}>
          <button type="button" className={styles.actionCard} onClick={onOpen}>
            <div className={styles.artBox}>
              <DxfFileIllustration />
            </div>
            <div className={styles.cardTitleRow}>
              <span className={styles.cardTitle}>DXF 열기</span>
              <kbd className={styles.shortcut}>⌘O</kbd>
            </div>
            <span className={styles.cardSub}>가지고 있는 패턴 파일 열기</span>
          </button>
          <button type="button" className={styles.actionCard} onClick={onOpenTemplates}>
            <div className={styles.artBox}>
              <GarmentPatternIllustration />
            </div>
            <div className={styles.cardTitleRow}>
              <span className={styles.cardTitle}>원형으로 시작</span>
            </div>
            <span className={styles.cardSub}>기본 옷 원형에서 바로 시작</span>
          </button>
        </div>
      </section>
    </div>
  );
}
