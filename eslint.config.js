import config from '@tada5hi/eslint-config';

export default [
    ...await config(),
    {
        rules: {
            // Uint8Array.fromBase64/#toBase64 need Node 25+; engines.node is >=24.
            // Re-enable once engines.node is raised to >=25.
            'unicorn/prefer-uint8array-base64': 'off',
        },
    },
    {
        ignores: [
            '**/dist/**',
            '**/*.d.ts',
            '**/node_modules/**',
            '**/.nx/**',
            '**/writable/**',
        ],
    },
];
