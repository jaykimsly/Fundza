'use client';

import { useState, useEffect } from 'react';
import { Question } from '@/types';
import Link from 'next/link';
import QuestionComponent from './Question';
import StatusScreen from './StatusScreen';
import { EmptyState } from '@/components/ui';
import { supabase } from '@/lib/supabase';

interface Props {
  topicId: string | null;
  subjectId?: string;
  subjectCode?: string;
  subjectName?: string;
  mode?: 'subject' | 'mixed' | 'quick';
  /** Mixed practice: the learner's enrolled subject ids, so questions come only from their subjects. */
  subjectIds?: string[];
}

const QUICK_COUNT = 5;
const SESSION_COUNT = 20;

function shuffle<T>(items: T[]) {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

type LiveAnswer = {
  correct_answer: string;
  explanation: string | null;
  steps: unknown;
};

type LiveQuestion = {
  id: string;
  question_text: string;
  difficulty: string | null;
  topic_id: string | null;
  question_options?: { label: string; option_text: string }[] | null;
  question_answers?: LiveAnswer | LiveAnswer[] | null;
};

function toQuestion(q: LiveQuestion): Question {
  const rawAnswer = q.question_answers;
  const answer = Array.isArray(rawAnswer) ? rawAnswer[0] ?? null : rawAnswer ?? null;
  const options = [...(q.question_options ?? [])].sort((a, b) => a.label.localeCompare(b.label));

  return {
    id: q.id,
    topicId: q.topic_id ?? '',
    questionText: q.question_text,
    options: options.map((option) => ({ label: option.label, text: option.option_text })),
    correctAnswer: answer?.correct_answer ?? '',
    explanation: answer?.explanation ?? 'Review the worked answer and try again.',
    steps: Array.isArray(answer?.steps) ? answer.steps.map(String) : [],
    difficulty: q.difficulty === 'easy' || q.difficulty === 'hard' ? q.difficulty : 'medium',
  };
}

export default function Quiz({ topicId, subjectId, subjectCode, subjectName, mode = 'subject', subjectIds }: Props) {
  const [questions, setQuestions] = useState<Question[]>([]);
  const [currentIndex, setCurrentIndex] = useState(0);
  const [selectedAnswer, setSelectedAnswer] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [score, setScore] = useState(0);
  const [showResults, setShowResults] = useState(false);
  const [retryMode, setRetryMode] = useState(false);
  const [wrongQuestions, setWrongQuestions] = useState<Question[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const reset = () => {
    setCurrentIndex(0);
    setSelectedAnswer(null);
    setSubmitted(false);
    setScore(0);
    setShowResults(false);
    setRetryMode(false);
    setWrongQuestions([]);
  };

  const loadQuestions = async () => {
    setLoading(true);
    setLoadError(null);

    try {
      let topicIds: string[] | null = topicId ? [topicId] : null;

      if (!topicId && mode === 'mixed' && subjectIds) {
        const { data: topics, error: topicsError } = await supabase
          .from('topics')
          .select('id')
          .in('subject_id', subjectIds.length ? subjectIds : ['00000000-0000-0000-0000-000000000000']);

        if (topicsError) throw topicsError;
        topicIds = (topics ?? []).map((topic) => topic.id);
      } else if (!topicId && subjectId) {
        const { data: topics, error: topicsError } = await supabase
          .from('topics')
          .select('id')
          .eq('subject_id', subjectId);

        if (topicsError) throw topicsError;
        topicIds = (topics ?? []).map((topic) => topic.id);
      } else if (!topicId && subjectCode) {
        const { data: subject, error: subjectError } = await supabase
          .from('subjects_catalog')
          .select('id')
          .eq('code', subjectCode)
          .maybeSingle();

        if (subjectError) throw subjectError;

        if (subject?.id) {
          const { data: topics, error: topicsError } = await supabase
            .from('topics')
            .select('id')
            .eq('subject_id', subject.id);

          if (topicsError) throw topicsError;
          topicIds = (topics ?? []).map((topic) => topic.id);
        } else {
          topicIds = [];
        }
      }

      // A subject with no topics has no questions: show the empty state, don't query with a fake id.
      if (topicIds !== null && topicIds.length === 0) {
        setQuestions([]);
        reset();
        return;
      }

      let query = supabase
        .from('questions')
        .select('id, question_text, difficulty, topic_id, question_options(label, option_text), question_answers(correct_answer, explanation, steps)')
        .eq('status', 'published')
        .limit(300);

      if (topicIds !== null) query = query.in('topic_id', topicIds);

      const { data, error } = await query;
      if (error) throw error;

      const live = ((data ?? []) as LiveQuestion[])
        .map(toQuestion)
        .filter((question) => question.correctAnswer && question.options.length >= 4);

      // Never substitute questions from another subject: an empty bank shows an honest empty state.
      setQuestions(shuffle(live).slice(0, mode === 'quick' ? QUICK_COUNT : SESSION_COUNT));
      reset();
    } catch (err: unknown) {
      console.error('Quiz load error:', err);
      setQuestions([]);
      setLoadError('We could not load practice questions. Check your connection and try again.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    let cancelled = false;

    const run = async () => {
      if (cancelled) return;
      await loadQuestions();
    };

    void run();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [topicId, subjectId, subjectCode, mode, subjectIds?.join(',')]);

  const currentQuestion = questions[currentIndex];

  const handleSubmit = () => {
    if (!selectedAnswer || !currentQuestion) return;
    setSubmitted(true);
    if (selectedAnswer === currentQuestion.correctAnswer) {
      setScore((current) => current + 1);
    } else {
      setWrongQuestions((current) => [...current, currentQuestion]);
    }
  };

  const handleNext = () => {
    if (currentIndex < questions.length - 1) {
      setCurrentIndex((current) => current + 1);
      setSelectedAnswer(null);
      setSubmitted(false);
    } else {
      setShowResults(true);
    }
  };

  const handleRetry = () => {
    if (!wrongQuestions.length) return;
    setQuestions(wrongQuestions);
    setWrongQuestions([]);
    setCurrentIndex(0);
    setSelectedAnswer(null);
    setSubmitted(false);
    setScore(0);
    setShowResults(false);
    setRetryMode(true);
  };

  const saveAttempt = async () => {
    const studentId = localStorage.getItem('fundza_student_id');
    if (!studentId) return;
    try {
      await supabase.from('quiz_attempts').insert({
        student_id: studentId,
        topic_id: topicId,
        score,
        total_questions: questions.length,
      });
    } catch (err) {
      console.error('Could not save quiz attempt:', err);
    }
  };

  useEffect(() => {
    if (showResults && !retryMode) void saveAttempt();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showResults, retryMode]);

  if (loading) {
    return <div className="card" aria-busy="true"><h2>Loading your quiz</h2><div className="skeleton skeleton-block" /></div>;
  }

  if (loadError && questions.length === 0) {
    return <StatusScreen kind="error" message={loadError} onRetry={loadQuestions} />;
  }

  if (!currentQuestion) {
    return (
      <EmptyState
        icon="quiz"
        title={subjectName && mode !== 'mixed' ? `No ${subjectName} questions yet` : 'No practice questions yet'}
        action={<div className="fd-form-actions" style={{ justifyContent: 'center' }}><Link href="/quiz" className="fd-button fd-button-primary">Choose another subject</Link><Link href="/study" className="fd-button fd-button-secondary">Study the topics</Link></div>}
      >
        We&apos;re adding questions from past papers for this subject. Until then, practise a subject that has questions, or study its topics.
      </EmptyState>
    );
  }

  if (showResults) {
    const percentage = Math.round((score / questions.length) * 100);
    return <div className="card"><h2>{retryMode ? 'Retry Results' : 'Quiz Complete'}</h2>{loadError && <div className="warning-box">{loadError}</div>}<div style={{ textAlign: 'center', padding: '2rem 0' }}><div style={{ fontSize: '3rem', fontWeight: 700 }}>{percentage}%</div><p style={{ color: 'var(--fd-text-muted)', marginTop: '.5rem' }}>{score} correct out of {questions.length}</p></div>{!retryMode && wrongQuestions.length > 0 && <div style={{ marginBottom: '1.5rem' }}><p style={{ color: 'var(--fd-danger)', marginBottom: '.75rem' }}>You got {wrongQuestions.length} question{wrongQuestions.length > 1 ? 's' : ''} wrong.</p><button onClick={handleRetry} className="btn btn-secondary">Retry Wrong Questions</button></div>}<div style={{ display: 'flex', gap: '.75rem', flexWrap: 'wrap' }}><button onClick={loadQuestions} className="btn">Restart Quiz</button><Link href="/quiz" className="btn btn-secondary">Back to Practice</Link><Link href="/progress" className="btn btn-success">View Progress</Link></div></div>;
  }

  return <div><div className="fd-quiz-progress" aria-label={`Question ${currentIndex + 1} of ${questions.length}`}><span className="fd-quiz-progress-label">Question {currentIndex + 1} of {questions.length}</span><span className="fd-quiz-progress-track" aria-hidden="true"><span style={{ width: `${((currentIndex + (submitted ? 1 : 0)) / questions.length) * 100}%` }} /></span></div><div className="card"><QuestionComponent question={currentQuestion} selectedAnswer={selectedAnswer} submitted={submitted} onSelect={setSelectedAnswer} />{!submitted ? <button onClick={handleSubmit} className="btn" disabled={!selectedAnswer}>Submit</button> : <div><div style={{ padding: '1rem', borderRadius: '8px', marginBottom: '1rem', background: selectedAnswer === currentQuestion.correctAnswer ? 'color-mix(in srgb, var(--fd-success) 10%, var(--fd-surface))' : 'color-mix(in srgb, var(--fd-danger) 10%, var(--fd-surface))', color: selectedAnswer === currentQuestion.correctAnswer ? 'var(--fd-success)' : 'var(--fd-danger)', fontWeight: 600 }}>{selectedAnswer === currentQuestion.correctAnswer ? '✓ CORRECT' : '✗ NOT QUITE'}{selectedAnswer !== currentQuestion.correctAnswer && <span style={{ display: 'block', marginTop: '.5rem', fontWeight: 400 }}>Correct answer: {currentQuestion.correctAnswer}</span>}</div><div className="explanation"><strong>Explanation:</strong><p style={{ marginTop: '.5rem' }}>{currentQuestion.explanation}</p>{currentQuestion.steps.length > 0 && <ol className="steps">{currentQuestion.steps.map((step, index) => <li key={index}>{step}</li>)}</ol>}</div><button onClick={handleNext} className="btn">{currentIndex < questions.length - 1 ? 'Next Question' : 'See Results'}</button></div>}</div><div style={{ marginTop: '1rem', textAlign: 'center', color: 'var(--fd-text-muted)', fontSize: '.875rem' }}>Score so far: {score} / {currentIndex + (submitted ? 1 : 0)}</div></div>;
}
