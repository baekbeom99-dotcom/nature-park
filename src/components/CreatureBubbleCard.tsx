import { forwardRef } from 'react';
import type { CreatureInstance } from '../types/world';
import './hud.css';

export interface CreatureBubbleCardProps {
  creature: CreatureInstance | null;
  onClose: () => void;
  onFeed: (creature: CreatureInstance) => void;
}

/**
 * 외부에서 ref.current.style.transform = `translate3d(x px, y px, 0)` 로 위치를 갱신한다.
 * 가운데 정렬/위쪽 오프셋은 내부 요소가 처리하므로 바깥 transform을 덮어써도 안전하다.
 */
export const CreatureBubbleCard = forwardRef<HTMLDivElement, CreatureBubbleCardProps>(
  function CreatureBubbleCard({ creature, onClose, onFeed }, ref) {
    if (!creature) return null;
    const { record, species } = creature;
    return (
      <div className="np-bubble" ref={ref} style={{ transform: 'translate3d(-9999px,-9999px,0)' }}>
        <div className="np-bubble-inner" role="dialog" aria-label={`${record.nickname} 정보`}>
          <button className="np-bubble-close" aria-label="닫기" onClick={onClose}>
            ✕
          </button>
          <strong style={{ fontSize: 18 }}>{record.nickname || species.nameKo}</strong>
          <small>{species.nameKo}</small>
          {record.studentName && <span>{record.studentName}가 그렸어요</span>}
          <span style={{ fontSize: 14 }}>{species.description}</span>
          <button onClick={() => onFeed(creature)}>먹이 주기</button>
        </div>
      </div>
    );
  },
);
