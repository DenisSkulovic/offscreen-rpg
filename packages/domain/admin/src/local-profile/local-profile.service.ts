import {
  parseLocalAdminProfile,
  type ExpectedLocalAdmin,
  type LocalAdminProfile,
} from './local-profile.rules.js';
import type { ProfileFileClient } from './profile-file.client.js';

/** This checkout's local operator profile. */
export class LocalProfileService {
  constructor(private readonly files: ProfileFileClient) {}

  read(path: string, expected: ExpectedLocalAdmin): LocalAdminProfile {
    return parseLocalAdminProfile(this.files.readPrivateFile(path), expected);
  }
}
