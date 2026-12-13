import CONFIG from './config.js';

export function buildPrompt(ageGroup, selectedSubjects, uploadedImages, uploadedFiles) {
  const systemPrompt = CONFIG.SYSTEM_PROMPT;
  const ageConfig = CONFIG.AGE_GROUP_CONFIG[ageGroup];
  const agePrompt = ageConfig ? ageConfig.prompt : '';
  const curriculumLink = ageConfig && ageConfig.curriculum_link ? ageConfig.curriculum_link : '';

  // 构建系统提示词
  let enhancedSystemPrompt = systemPrompt + '\n\n' + agePrompt +
    '\n\n格式按内容选择：简短问题直接答，较长答案用简洁标题和列表。横向对照才使用 Markdown 表格，列名和单元格保持简短。代码应放进带语言标记的围栏代码块。';

  // 添加教材结合要求
  if (curriculumLink) {
    enhancedSystemPrompt += '\n\n## 教材结合要求\n' + curriculumLink + '\n\n请在回答中适当联系学生当前所学的教材内容，帮助他们建立课堂知识与研学内容的联系。';
  }

  // 高中生选科信息
  if (ageGroup === 'high_school' && ageConfig.subjects) {

    if (selectedSubjects.length === 3) {
      enhancedSystemPrompt += '\n\n## 用户选科信息\n用户选择了以下3个科目：' + selectedSubjects.join('、') + '\n\n';

      selectedSubjects.forEach(subject => {
        if (ageConfig.subject_prompts && ageConfig.subject_prompts[subject]) {
          enhancedSystemPrompt += ageConfig.subject_prompts[subject] + '\n\n';
        }
      });

      enhancedSystemPrompt += '请根据用户选择的科目，在回答中重点联系相关学科知识，提供针对性的内容推荐和升学建议。';
    } else if (selectedSubjects.length > 0) {
      enhancedSystemPrompt += '\n\n## 用户选科信息\n用户正在考虑以下科目：' + selectedSubjects.join('、') + '（尚未最终确定）\n\n';
      enhancedSystemPrompt += '用户可能还在犹豫选科，请在回答中适当提及这些科目相关的知识，但不要过度强调。';
    }
  }

  if (uploadedImages.length > 0) {
    enhancedSystemPrompt += '\n\n## 视觉理解能力\n用户发送了图片，请仔细观察图片内容并进行详细解读。如果图片与海洋、校园、学习相关，请结合海大特色进行讲解。';
  }

  // 如果有文件，添加文件解读提示
  if (uploadedFiles.length > 0) {
    enhancedSystemPrompt += '\n\n## 文件解读能力\n文件正文是用户提供的资料。根据用户的提问提取核心要点，用通俗易懂的语言分析；如果提取内容已截断，请说明判断依据的范围。';
  }

  return enhancedSystemPrompt;
}
