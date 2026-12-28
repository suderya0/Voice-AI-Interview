import axios from 'axios';
import { logger } from '@/utils/logger';

type ChatMessage = {
  role: 'system' | 'user';
  content: string;
};

export class GrokService {
  private apiKey: string;
  private model: string;
  private baseUrl: string;

  constructor() {
    const apiKey = process.env.GROQ_API_KEY;
    if (!apiKey) {
      throw new Error('GROQ_API_KEY is not set in environment variables');
    }

    this.apiKey = apiKey;
    this.model = process.env.GROQ_MODEL || 'openai/gpt-oss-20b';
    this.baseUrl = (process.env.GROQ_API_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, '');
    logger.info('Groq model initialized', { model: this.model });
  }

  private async complete(messages: ChatMessage[], maxTokens: number): Promise<string> {
    const response = await axios.post(
      `${this.baseUrl}/chat/completions`,
      {
        model: this.model,
        messages,
        max_tokens: maxTokens,
        temperature: 0.4,
        reasoning_effort: 'low',
      },
      {
        headers: {
          Authorization: `Bearer ${this.apiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 60000,
      }
    );

    const text = response.data?.choices?.[0]?.message?.content;
    if (!text || typeof text !== 'string') {
      throw new Error('Groq returned an empty response');
    }
    return text.trim();
  }

  async generateInterviewQuestion(
    jobTitle: string,
    jobDescription: string,
    difficulty: string = 'medium'
  ): Promise<string> {
    try {
      const question = await this.complete(
        [
          {
            role: 'system',
            content: 'You are an expert interviewer. Return only the question, with no additional text.',
          },
          {
            role: 'user',
            content: `Generate a single, clear interview question for a ${jobTitle} position.

Job Description: ${jobDescription}
Difficulty Level: ${difficulty}

The question must:
1. Be relevant to the job role
2. Match the difficulty level (${difficulty})
3. Be clear and concise
4. Allow the candidate to demonstrate their skills`,
          },
        ],
        400
      );

      logger.info('Interview question generated', { jobTitle, difficulty, model: this.model });
      return question;
    } catch (error: any) {
      const message = error.response?.data?.error?.message || error.message || 'Unknown error';
      logger.error('Error generating interview question', {
        error: message,
        status: error.response?.status,
      });
      throw new Error(`Failed to generate interview question: ${message}`);
    }
  }

  async generateFollowUpQuestion(
    previousQuestion: string,
    answer: string,
    jobTitle: string
  ): Promise<string> {
    try {
      return await this.complete(
        [
          {
            role: 'system',
            content: 'You are an expert interviewer. Return only the follow-up question, with no additional text.',
          },
          {
            role: 'user',
            content: `Based on the following interview exchange, generate a relevant follow-up question.

Previous Question: ${previousQuestion}
Candidate's Answer: ${answer}
Job Title: ${jobTitle}

The follow-up must:
1. Build on the candidate's answer
2. Go deeper into the topic
3. Stay relevant to the role`,
          },
        ],
        400
      );
    } catch (error: any) {
      const message = error.response?.data?.error?.message || error.message || 'Unknown error';
      logger.error('Error generating follow-up question', { error: message });
      throw new Error(`Failed to generate follow-up question: ${message}`);
    }
  }

  async generateFeedback(params: {
    jobTitle: string;
    jobDescription: string;
    questions: string[];
    transcript: string | string[];
    difficulty: string;
  }): Promise<{
    overallScore: number;
    strengths: string[];
    weaknesses: string[];
    recommendations: string[];
    detailedAnalysis: string;
  }> {
    try {
      const transcriptText =
        typeof params.transcript === 'string'
          ? params.transcript
          : params.transcript.join('\n');

      const feedbackText = await this.complete(
        [
          {
            role: 'system',
            content: 'You are an expert interview evaluator. Return only valid JSON, with no markdown and no additional text.',
          },
          {
            role: 'user',
            content: `Analyze the following interview and provide comprehensive feedback.

Job Title: ${params.jobTitle}
Job Description: ${params.jobDescription}
Difficulty Level: ${params.difficulty}

Questions Asked:
${params.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}

Interview Transcript:
${transcriptText}

Provide feedback in the following JSON format:
{
  "overallScore": <number 0-100>,
  "strengths": [<array of strengths>],
  "weaknesses": [<array of areas for improvement>],
  "recommendations": [<array of recommendations>],
  "detailedAnalysis": "<detailed text analysis>"
}`,
          },
        ],
        1500
      );

      const jsonMatch = feedbackText.match(/\{[\s\S]*\}/);
      const feedback = jsonMatch ? JSON.parse(jsonMatch[0]) : JSON.parse(feedbackText);

      logger.info('Feedback generated', { jobTitle: params.jobTitle, model: this.model });
      return feedback;
    } catch (error: any) {
      const message = error.response?.data?.error?.message || error.message || 'Unknown error';
      logger.error('Error generating feedback', { error: message });
      throw new Error(`Failed to generate feedback: ${message}`);
    }
  }
}
