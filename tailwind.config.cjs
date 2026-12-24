module.exports = {
    content: ["./index.html", "./auth.js"],
    theme: {
        extend: {
            colors: {
                sri: {
                    obsidian: '#050914',
                    navy: '#091124',
                    slate: '#0F1C3A',
                    royal: '#1D4ED8',
                    indigo: '#4F46E5',
                    cyan: '#06B6D4',
                    glow: '#38BDF8',
                    ice: '#F0F7FF',
                    mist: '#F8FAFC',
                    muted: '#64748B',
                }
            },
            fontFamily: {
                sans: ['Inter', 'sans-serif'],
                display: ['Plus Jakarta Sans', 'sans-serif'],
                mono: ['JetBrains Mono', 'monospace'],
            }
        }
    }
};
