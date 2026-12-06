import { ApplicationConfig, provideBrowserGlobalErrorListeners } from '@angular/core';
import { provideHttpClient, withInterceptors } from '@angular/common/http';
import { provideRouter, withComponentInputBinding } from '@angular/router';
import { MAT_SNACK_BAR_DEFAULT_OPTIONS, MatSnackBar } from '@angular/material/snack-bar';
import { VfSnackBar } from '@core/services/vf-snack-bar';
import { authInterceptor } from '@core/interceptors/auth.interceptor';
import { MockRegistry } from '@core/mock/mock-registry';
import { mockInterceptor } from '@core/mock/mock.interceptor';
import { routes } from './app.routes';
import { environment } from '@env/environment';

export const appConfig: ApplicationConfig = {
  providers: [
    provideBrowserGlobalErrorListeners(),
    provideRouter(routes, withComponentInputBinding()),
    // MockRegistry là stateful (nhớ các thao tác ghi) nên phải là singleton.
    MockRegistry,
    // Thông báo (snackbar) luôn hiện ở góc trên bên phải.
    { provide: MatSnackBar, useClass: VfSnackBar },
    {
      provide: MAT_SNACK_BAR_DEFAULT_OPTIONS,
      useValue: { horizontalPosition: 'end', verticalPosition: 'top', duration: 4000 },
    },
    provideHttpClient(
      withInterceptors(
        // Thứ tự quan trọng: authInterceptor chạy trước để gắn token, rồi mới
        // tới mockInterceptor. Mock đứng sau nên vẫn thấy được header thật.
        environment.useMock ? [authInterceptor, mockInterceptor] : [authInterceptor],
      ),
    ),
  ],
};
