// Cấu hình bảng màu thương hiệu và font chữ dùng chung cho Tailwind CSS CDN
if (typeof tailwind !== "undefined") {
    tailwind.config = {
        theme: {
            extend: {
                fontFamily: {
                    sans: ["Inter", "sans-serif"]
                },
                colors: {
                    tvuBlue: "#0054A6",
                    tvuBlueDark: "#003B73",
                    tvuGreen: "#16A34A"
                }
            }
        }
    };
}

