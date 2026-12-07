// 打印当前配置的端口，给 start.bat / start.command 用
import { loadConfig } from '../lib/core.mjs';
console.log(Number(process.env.PORT || loadConfig().port || 6125));
