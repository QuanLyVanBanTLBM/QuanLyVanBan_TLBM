import React from 'react';
import { MeetingBooking } from '@app-types/meeting';
import { useTranslation } from '@i18n/translate';
import { minutesToHHMM } from '@lib/meetingCalendar';

export interface WeekTimelineEventCardProps {
  variant: 'single' | 'cluster';
  booking: MeetingBooking;
  clusterBookings?: MeetingBooking[];
  startMin: number;
  endMin: number;
  column: number;
  totalColumns: number;
  isOverlay?: boolean;
  timelineStartHour: number;
  timelineEndHour: number;
  hourHeightPx: number;
  roomName: string;
  roomLocation?: string;
  organizerName: string;
  departmentName?: string;
  headerClass: string;
  isFirstColumn?: boolean;
  isMenuOpen: boolean;
  canModify: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onSelect: () => void;
  onEdit?: () => void;
  onCancel?: () => void;
}

const COMPACT_CARD_MAX_HEIGHT_PX = 64;
const MIN_CARD_HEIGHT_PX = 30;

/**
 * Thẻ sự kiện cho chế độ xem Tuần theo bố cục 2 phần (Header màu đậm + Body nền surface),
 * tự động thu gọn về 1 tầng khi thời lượng ngắn hoặc cột chồng lấn hẹp.
 */
export const WeekTimelineEventCard: React.FC<WeekTimelineEventCardProps> = ({
  variant,
  booking,
  clusterBookings = [],
  startMin,
  endMin,
  column,
  totalColumns,
  isOverlay = false,
  timelineStartHour,
  timelineEndHour,
  hourHeightPx,
  roomName,
  roomLocation,
  organizerName,
  departmentName,
  headerClass,
  isFirstColumn = false,
  isMenuOpen,
  canModify,
  onToggleMenu,
  onCloseMenu,
  onSelect,
  onEdit,
  onCancel,
}) => {
  const { t } = useTranslation();

  const topPx = ((startMin - timelineStartHour * 60) / 60) * hourHeightPx;
  const heightPx = Math.max(
    MIN_CARD_HEIGHT_PX,
    ((endMin - startMin) / 60) * hourHeightPx - 2
  );

  const isNarrow = totalColumns > 1;
  const isTwoZone = heightPx >= COMPACT_CARD_MAX_HEIGHT_PX && !isOverlay;
  const showMenuBtn = variant === 'single' && !isNarrow && !isOverlay;
  const isCancelled = booking.trang_thai === 'CANCELLED';
  const isCompleted = booking.trang_thai === 'COMPLETED';

  const startShort = booking.start_time.slice(0, 5);
  const timeRange = `${startShort} - ${booking.end_time.slice(0, 5)}`;
  const clusterTimeLabel = `${minutesToHHMM(startMin)} - ${minutesToHHMM(endMin)}`;
  const hiddenCount = Math.max(0, clusterBookings.length - 1);

  const widthPct = isOverlay ? 38 : 100 / totalColumns;
  const leftPct = isOverlay ? 62 : column * widthPct;
  const marginPx = isNarrow || isOverlay ? 1 : 2;

  const openUpward = endMin >= (timelineEndHour - 1) * 60;
  const showQuickEditCancel = canModify && !isCancelled && !isCompleted && Boolean(onEdit || onCancel);
  const thirdLineText = roomLocation
    ? departmentName
      ? `${organizerName} · ${departmentName}`
      : organizerName
    : departmentName || '';

  const titleClass = heightPx >= 112 && !isNarrow ? 'line-clamp-2' : 'truncate';
  const tooltipText =
    variant === 'cluster'
      ? clusterBookings
          .map((b) => `${b.start_time.slice(0, 5)} - ${b.end_time.slice(0, 5)} | ${b.title}`)
          .join('\n')
      : `${timeRange} | ${booking.title} | ${roomName}${roomLocation ? ` (${roomLocation})` : ''} | ${organizerName}`;

  const zIndexClass = isMenuOpen ? 'z-30' : isOverlay ? 'z-20' : 'z-10';
  const paddingHeader = isNarrow || isOverlay ? 'px-1.5 py-1' : 'px-2.5 py-1.5';
  const paddingBody = isNarrow ? 'px-1.5 py-1' : 'px-2.5 py-1.5';

  return (
    <div
      data-week-card-menu-root={isMenuOpen ? 'open' : undefined}
      style={{
        top: `${topPx + 1}px`,
        height: `${heightPx}px`,
        left: `calc(${leftPct}% + ${marginPx}px)`,
        width: `calc(${widthPct}% - ${marginPx * 2}px)`,
      }}
      className={`meeting-cal-week-card absolute ${zIndexClass} ${
        isCancelled ? 'meeting-cal-week-card--cancelled' : ''
      }`}
    >
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onSelect();
        }}
        title={tooltipText}
        aria-label={
          variant === 'cluster'
            ? `${booking.title} (${t('meetings.calendar.overlapClusterCount', {
                count: String(hiddenCount),
              })})`
            : undefined
        }
        className="meeting-cal-event meeting-cal-week-card__trigger"
      >
        {isTwoZone ? (
          <>
            {/* Header màu đậm chữ trắng */}
            <div
              className={`meeting-cal-week-card__head ${headerClass} ${paddingHeader} ${
                showMenuBtn ? 'pr-7' : ''
              }`}
            >
              <p
                className={`text-[11px] font-bold leading-snug break-words ${titleClass} ${
                  isCancelled ? 'line-through' : ''
                }`}
              >
                {isCancelled && (
                  <span className="mr-1 font-extrabold">
                    {t('meetings.calendar.cancelledPrefix')}
                  </span>
                )}
                <span>{booking.title}</span>
              </p>
              <p className="text-[10px] opacity-95 leading-tight mt-0.5 truncate tabular-nums">
                {variant === 'cluster' ? clusterTimeLabel : timeRange}
              </p>
            </div>

            {/* Body nền surface tách biệt */}
            <div className={`meeting-cal-week-card__body ${paddingBody} flex flex-col justify-between gap-0.5`}>
              {variant === 'cluster' ? (
                <div className="space-y-1 min-w-0">
                  <span
                    className={`meeting-cal-cluster-badge inline-flex items-center rounded font-black leading-tight ${
                      isNarrow
                        ? 'max-w-full px-1 py-0.5 text-[9.5px] whitespace-normal text-center'
                        : 'px-1.5 py-0.5 text-[10px] leading-none whitespace-nowrap'
                    }`}
                  >
                    {t('meetings.calendar.overlapClusterCount', {
                      count: String(hiddenCount),
                    })}
                  </span>
                  {heightPx >= 100 && (
                    <p className="text-[11px] font-medium text-secondary truncate">
                      {roomName}
                    </p>
                  )}
                </div>
              ) : (
                <div className="space-y-0.5 min-w-0">
                  <p className="text-[11px] font-semibold text-main truncate">
                    {roomName}
                  </p>
                  {heightPx >= 100 && (
                    <p className="text-[10px] text-secondary truncate">
                      {roomLocation || organizerName}
                    </p>
                  )}
                  {heightPx >= 132 && thirdLineText && (
                    <p className="text-[10px] text-muted truncate">
                      {thirdLineText}
                    </p>
                  )}
                </div>
              )}
            </div>
          </>
        ) : (
          /* Fallback gọn cho cuộc họp ngắn (< 48 phút) hoặc badge overlay hẹp */
          <div
            className={`meeting-cal-week-card__head ${headerClass} h-full flex items-center justify-between gap-1 ${paddingHeader} ${
              showMenuBtn ? 'pr-7' : ''
            }`}
          >
            <div className="min-w-0 flex-1">
              <p
                className={`text-[11px] font-bold leading-tight truncate ${
                  isCancelled ? 'line-through' : ''
                }`}
              >
                {isCancelled && (
                  <span className="mr-1 font-extrabold">
                    {t('meetings.calendar.cancelledPrefix')}
                  </span>
                )}
                <span>{booking.title}</span>
              </p>
              {heightPx >= 42 && (
                <p className="text-[10px] opacity-95 truncate leading-tight">
                  {variant === 'cluster' ? clusterTimeLabel : `${startShort} · ${roomName}`}
                </p>
              )}
            </div>
            {variant === 'cluster' && (
              <span className="meeting-cal-cluster-badge shrink-0 px-1.5 py-0.5 rounded text-[10px] font-black leading-none">
                {`+${hiddenCount}`}
              </span>
            )}
          </div>
        )}
      </button>

      {/* Nút ⋮ tách biệt ngoài trigger button (tránh lồng button trong button) */}
      {showMenuBtn && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onToggleMenu();
          }}
          aria-haspopup="menu"
          aria-expanded={isMenuOpen}
          aria-label={t('meetings.calendar.cardActionsAria', { title: booking.title })}
          className="meeting-cal-week-card__menu-btn absolute top-1.5 right-1.5 z-20 w-5 h-5 cursor-pointer"
        >
          <i className="fa-solid fa-ellipsis-vertical text-[10px]" aria-hidden="true" />
        </button>
      )}

      {/* Menu thao tác nhanh */}
      {showMenuBtn && isMenuOpen && (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className={`meeting-cal-week-card__popover absolute z-40 w-36 p-1 ${
            isFirstColumn ? 'left-1.5' : 'right-1.5'
          } ${openUpward ? 'bottom-full mb-1' : 'top-8'}`}
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              onCloseMenu();
              onSelect();
            }}
            className="meeting-cal-week-card__popover-item px-2.5 py-1.5 text-[12px] font-semibold cursor-pointer"
          >
            <i className="fa-solid fa-circle-info text-primary text-[11px] w-3.5" aria-hidden="true" />
            <span>{t('meetings.viewDetailBtn')}</span>
          </button>

          {showQuickEditCancel && onEdit && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onCloseMenu();
                onEdit();
              }}
              className="meeting-cal-week-card__popover-item px-2.5 py-1.5 text-[12px] font-semibold cursor-pointer"
            >
              <i className="fa-solid fa-pen-to-square text-secondary text-[11px] w-3.5" aria-hidden="true" />
              <span>{t('meetings.actions.edit')}</span>
            </button>
          )}

          {showQuickEditCancel && onCancel && (
            <button
              type="button"
              role="menuitem"
              onClick={() => {
                onCloseMenu();
                onCancel();
              }}
              className="meeting-cal-week-card__popover-item meeting-cal-week-card__popover-item--danger px-2.5 py-1.5 text-[12px] font-semibold cursor-pointer"
            >
              <i className="fa-solid fa-ban text-[11px] w-3.5" aria-hidden="true" />
              <span>{t('meetings.actions.cancel')}</span>
            </button>
          )}
        </div>
      )}
    </div>
  );
};

export default WeekTimelineEventCard;
