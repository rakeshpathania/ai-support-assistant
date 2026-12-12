import { CanActivate, ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { APP_CONFIG, AppConfig } from '../config/config';

/** With DEMO_MODE=true, visitors to the public demo can't add or delete help center articles. */
@Injectable()
export class DemoReadOnlyGuard implements CanActivate {
  constructor(@Inject(APP_CONFIG) private readonly config: AppConfig) {}

  canActivate(): boolean {
    if (this.config.demoMode) {
      throw new ForbiddenException('Changing the help center is turned off in the public demo');
    }
    return true;
  }
}
