import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

/**
 * Ảnh đại diện dùng chung cho header khách hàng và khu vực vận hành.
 * Có ảnh thì hiện ảnh; ảnh lỗi hoặc chưa có thì quay về chữ viết tắt.
 */
@Component({
  selector: 'app-user-avatar',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (showImage()) {
      <img [src]="src()!" alt="" (error)="failedSrc.set(src() ?? '')" />
    } @else {
      <span>{{ initials() }}</span>
    }
  `,
  styles: `
    :host {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      overflow: hidden;
      flex: 0 0 auto;
    }

    img {
      width: 100%;
      height: 100%;
      object-fit: cover;
      display: block;
    }

    span {
      line-height: 1;
    }
  `,
})
export class UserAvatar {
  readonly name = input('');
  readonly src = input<string | null | undefined>(null);

  protected readonly failedSrc = signal<string | null>(null);

  protected readonly showImage = computed(() => {
    const url = this.src();
    return !!url && this.failedSrc() !== url;
  });

  /** "Nguyễn Minh Anh" → "NA"; tên trống → "?". */
  protected readonly initials = computed(() => {
    const parts = this.name().trim().split(/\s+/).filter(Boolean);
    if (parts.length === 0) {
      return '?';
    }
    const first = parts[0][0] ?? '';
    const last = parts.length > 1 ? (parts[parts.length - 1][0] ?? '') : '';
    return (first + last).toUpperCase();
  });
}
