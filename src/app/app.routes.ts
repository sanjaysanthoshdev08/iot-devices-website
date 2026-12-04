import { Routes } from '@angular/router';

export const routes: Routes = [
  { path: 'dashboard', children: [] },
  { path: 'systems', children: [] },
  { path: 'device-login', children: [] },
  { path: 'privacy', children: [] },
  { path: 'terms', children: [] },
  { path: '', children: [] },
  { path: '**', redirectTo: '' }
];
