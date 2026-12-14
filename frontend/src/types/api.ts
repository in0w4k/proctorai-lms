export type RoleType = 'student' | 'teacher' | 'admin'
export type ExamType = 'quiz' | 'midterm' | 'final'
export type MediaType = 'video' | 'pdf' | 'image'
export type ReviewStatusType = 'pending' | 'approved' | 'flagged' | 'rejected'
export type RiskLevel = 'low' | 'medium' | 'high'
export type ViolationSeverity = 'low' | 'medium' | 'high'

export interface User {
  id: number
  username: string
  full_name: string
  email?: string | null
  role: RoleType
  group_id?: number | null
  group_name?: string | null
  is_active: boolean
  has_face_reference?: boolean
  reference_photo_url?: string | null
  created_at?: string
}

export interface LoginResponse {
  access_token: string
  token_type: string
  user: User
}

export interface Group {
  id: number
  name: string
  faculty?: string | null
  course_year: number
  created_at: string
  student_count: number
}

export interface GroupShort {
  id: number
  name: string
}

export interface Course {
  id: number
  code: string
  title: string
  description?: string | null
  credits: number
  semester: string
  teacher_id?: number | null
  teacher_name?: string | null
  groups: GroupShort[]
  lectures_count: number
  exams_count: number
  completed_lectures_count: number
  created_at: string
}

export interface Lecture {
  id: number
  course_id: number
  title: string
  description?: string | null
  media_url: string
  media_type: MediaType
  order_index: number
  duration_seconds?: number | null
  watched_seconds: number
  completed: boolean
  created_at: string
}

export interface StudentAttemptSummary {
  id: number
  status: string
  review_status: ReviewStatusType
  score?: number | null
  letter_grade: string
  trust_score: number
  started_at: string
  submitted_at?: string | null
}

export interface ExamStudentItem {
  id: number
  course_id: number
  course_code?: string | null
  course_title?: string | null
  title: string
  description?: string | null
  exam_type: ExamType
  duration_minutes: number
  passing_score: number
  max_attempts: number
  proctoring_enabled: boolean
  is_published: boolean
  available_from?: string | null
  available_until?: string | null
  questions_count: number
  attempts_used: number
  in_progress_attempt_id?: number | null
  latest_attempt?: StudentAttemptSummary | null
  created_at: string
}

export interface QuestionAdmin {
  id?: number
  text: string
  options: string[]
  correct_option_index: number
  media_url?: string | null
  points: number
  order_index: number
}

export interface ExamAdmin {
  id: number
  course_id: number
  course_code?: string | null
  course_title?: string | null
  title: string
  description?: string | null
  exam_type: ExamType
  duration_minutes: number
  passing_score: number
  max_attempts: number
  proctoring_enabled: boolean
  shuffle_questions: boolean
  is_published: boolean
  available_from?: string | null
  available_until?: string | null
  created_at: string
  questions: QuestionAdmin[]
}

export interface CourseDetailResponse {
  course: Course
  lectures: Lecture[]
  exams: ExamStudentItem[]
}

export interface QuestionStudent {
  id: number
  text: string
  options: string[]
  media_url?: string | null
  points: number
  order_index: number
}

export interface AttemptSessionResponse {
  attempt_id: number
  exam_id: number
  course_id: number
  exam_title: string
  exam_type: ExamType
  duration_minutes: number
  passing_score: number
  proctoring_enabled: boolean
  status: string
  started_at: string
  expires_at?: string | null
  remaining_seconds?: number | null
  trust_score: number
  answers: Record<string, number>
  questions: QuestionStudent[]
}

export interface AttemptSubmitResponse {
  attempt_id: number
  exam_id: number
  status: string
  score: number
  letter_grade: string
  gpa_points: number
  passed: boolean
  correct_count: number
  total_questions: number
  trust_score: number
  submitted_at: string
}

export interface StudentDashboardResponse {
  kpis: {
    gpa: number
    average_score: number
    courses_count: number
    lectures_completed: number
    lectures_total: number
    available_exams_count: number
    completed_exams_count: number
  }
  upcoming_exams: Array<{
    id: number
    course_id: number
    course_code: string
    course_title: string
    title: string
    exam_type: ExamType
    duration_minutes: number
    proctoring_enabled: boolean
    attempts_used: number
    max_attempts: number
    in_progress_attempt_id?: number | null
    available_until?: string | null
  }>
  recent_attempts: Array<{
    id: number
    exam_id: number
    exam_title: string
    exam_type: ExamType
    course_code: string
    course_title: string
    score: number
    letter_grade: string
    gpa_points: number
    passed: boolean
    trust_score: number
    review_status: ReviewStatusType
    submitted_at?: string | null
  }>
}

export interface StudentGradesResponse {
  summary: {
    gpa: number
    total_credits: number
    attempts_count: number
  }
  items: Array<{
    id: number
    exam_id: number
    course_id?: number | null
    course_code: string
    course_title: string
    credits: number
    semester: string
    exam_title: string
    exam_type: ExamType
    status: string
    review_status: ReviewStatusType
    review_comment?: string | null
    score?: number | null
    letter_grade: string
    gpa_points: number
    passed: boolean
    correct_count: number
    total_questions: number
    trust_score: number
    started_at?: string | null
    submitted_at?: string | null
  }>
}

export interface QuestionTiming {
  time_spent_sec: number
  answer_changes: number
}

export interface BehavioralMetrics {
  duration_minutes?: number
  violations_per_min?: number
  high_severity_count?: number
  gaze_head_count?: number
  speech_count?: number
  browser_cheat_events?: number
  identity_mismatch_count?: number
  rapid_guess_count?: number
  rapid_guess_ratio?: number
  avg_time_per_question_sec?: number
  avg_answer_changes?: number
  max_burst_60s?: number
  anomaly_score?: number
  is_anomalous?: boolean
  burst_penalty?: number
  risk_factors?: string[]
}

export interface ProctoringAttemptItem {
  id: number
  user_id: number
  student_username: string
  student_name: string
  group_id?: number | null
  group_name?: string | null
  course_id?: number | null
  course_code: string
  course_title: string
  exam_id: number
  exam_title: string
  exam_type: ExamType
  passing_score: number
  status: string
  review_status: ReviewStatusType
  review_comment?: string | null
  score?: number | null
  letter_grade: string
  correct_count: number
  total_questions: number
  trust_score: number
  anomaly_score?: number
  is_anomalous?: boolean
  risk_level: RiskLevel
  violation_count: number
  started_at?: string | null
  submitted_at?: string | null
}

export interface ViolationItem {
  id: number
  question_id?: number | null
  violation_type: string
  severity: ViolationSeverity
  details?: string | null
  screenshot_url?: string | null
  timestamp: string
}

export interface ProctoringAttemptDetail {
  attempt: ProctoringAttemptItem & {
    gpa_points: number
    behavioral_metrics?: BehavioralMetrics
    question_timings?: Record<string, QuestionTiming>
  }
  violations: ViolationItem[]
  question_breakdown: Array<{
    question_id: number
    text: string
    media_url?: string | null
    options: string[]
    correct_option_index: number
    student_option_index?: number | null
    is_correct: boolean
    points: number
  }>
}

export interface DistractorStat {
  index: number
  text: string
  is_correct: boolean
  count: number
  percentage: number
  upper_pct: number
  lower_pct: number
  status: 'correct' | 'effective' | 'non_functional' | 'misleading'
}

export interface QuestionPsychometricItem {
  question_id: number
  order_index: number
  text: string
  points: number
  difficulty_p: number
  difficulty_label: 'too_easy' | 'optimal' | 'too_hard'
  discrimination_d: number
  point_biserial_r: number
  discrimination_label: 'excellent' | 'good' | 'fair' | 'poor' | 'defective'
  rasch_b: number
  icc_curve: Array<{ theta: number; prob: number }>
  distractors: DistractorStat[]
  avg_time_sec: number
  avg_answer_changes: number
  violation_count: number
  violation_rate: number
  quality_verdict: 'excellent' | 'good' | 'needs_review' | 'defective'
  recommendations: string[]
}

export interface ExamPsychometricsResponse {
  exam: {
    id: number
    title: string
    exam_type: ExamType
    passing_score: number
    questions_count: number
  }
  summary: {
    attempts_count: number
    mean_score: number
    median_score: number
    std_dev: number
    pass_rate: number
    cronbach_alpha: number | null
    alpha_interpretation: string
    sem: number
  }
  items: QuestionPsychometricItem[]
}

export interface AnalyticsOverview {
  kpis: {
    users_count: number
    students_count: number
    groups_count: number
    courses_count: number
    attempts_count: number
    flagged_count: number
    average_score: number
    average_trust_score: number
  }
  violations_by_type: Array<{ type: string; count: number }>
  score_distribution: Array<{ range: string; count: number }>
}
