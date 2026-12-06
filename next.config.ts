import pkg from './package.json';
import type { NextConfig } from 'next';
const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version }, reactStrictMode: true };
export default nextConfig;
