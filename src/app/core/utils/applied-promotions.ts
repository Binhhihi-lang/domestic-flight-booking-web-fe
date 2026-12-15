import { BookingSegmentDetail } from '@core/models/booking.model';

/** Một khuyến mãi tự động đã áp cho một chặng — dùng để khách đối chiếu trong đơn. */
export interface AppliedPromotionView {
  key: string;
  code: string;
  name: string;
  discount: number;
  legLabel: string;
}

/** Tách khuyến mãi tự động khỏi từng chặng; bỏ qua chặng không được giảm giá. */
export function appliedPromotions(
  segments: BookingSegmentDetail[] | null | undefined,
): AppliedPromotionView[] {
  return (segments ?? [])
    .filter((seg) => Boolean(seg.promotion_code) && seg.promotion_discount_amount > 0)
    .map((seg) => ({
      key: String(seg.id),
      code: seg.promotion_code as string,
      name: seg.promotion_name?.trim() || (seg.promotion_code as string),
      discount: seg.promotion_discount_amount,
      legLabel: seg.segment_order === 1 ? 'Chặng đi' : 'Chặng về',
    }));
}
