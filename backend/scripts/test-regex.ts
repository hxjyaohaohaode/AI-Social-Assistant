// 临时测试脚本：验证契约扫描的正则表达式
const dec = '@Post';

// 修复后正则：分组1=开头引号，分组2=路径内容，\1反向引用开头引号
const regex = new RegExp(`^${dec}\\(\\s*(?:(['"\`])([^'"\`]*)\\1)?\\s*\\)`);
console.log('正则:', regex.source);

const testCases = [
  "@Post('login')",
  '@Post("login")',
  '@Post(`/path`)',
  '@Post()',
  "@Post(':id')",
  "@Get('users/:id/profile')",
  "@Post('login', { someOption: true })", // 带额外参数（不应匹配）
];

for (const tc of testCases) {
  const match = tc.match(regex);
  console.log(`输入: ${tc}`);
  console.log(`  匹配: ${match ? '是' : '否'}`);
  if (match) {
    console.log(`  分组2(路径): "${match[2] ?? '(undefined)'}"`);
  }
  console.log();
}
