import next from 'eslint-config-next';
const config = [...next, { ignores: ['convex/_generated/**', '.next/**', 'node_modules/**'] }];
export default config;
