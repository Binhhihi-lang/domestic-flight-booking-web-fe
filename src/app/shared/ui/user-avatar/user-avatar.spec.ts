import { TestBed } from '@angular/core/testing';
import { UserAvatar } from '@shared/ui/user-avatar/user-avatar';

describe('UserAvatar', () => {
  it('hiện chữ viết tắt khi chưa có ảnh và chuyển sang ảnh khi có URL', () => {
    const fixture = TestBed.createComponent(UserAvatar);
    fixture.componentRef.setInput('name', 'Nguyễn Minh Anh');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent?.trim()).toBe('NA');
    expect(el.querySelector('img')).toBeNull();

    fixture.componentRef.setInput('src', 'https://res.cloudinary.com/demo/avatar.png');
    fixture.detectChanges();

    expect(el.querySelector('img')?.getAttribute('src')).toBe(
      'https://res.cloudinary.com/demo/avatar.png',
    );
  });

  it('quay về chữ viết tắt khi ảnh lỗi và thử lại khi URL đổi', () => {
    const fixture = TestBed.createComponent(UserAvatar);
    fixture.componentRef.setInput('name', 'Nguyễn Minh Anh');
    fixture.componentRef.setInput('src', 'https://example.com/broken.png');
    fixture.detectChanges();

    const el = fixture.nativeElement as HTMLElement;
    el.querySelector('img')?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(el.textContent?.trim()).toBe('NA');

    fixture.componentRef.setInput('src', 'https://example.com/new.png');
    fixture.detectChanges();
    expect(el.querySelector('img')?.getAttribute('src')).toBe('https://example.com/new.png');
  });
});
