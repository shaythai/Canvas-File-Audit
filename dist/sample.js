export const coverageNames = ['Syllabus', 'Assignments', 'Pages', 'Discussion prompts', 'Announcements', 'Module items', 'Classic Quizzes', 'New Quizzes', 'Folder paths'];

const unused = [
  ['lecture-recording-week-02.mp4', 'Media / Recordings', 'video/mp4', 31000000, 2],
  ['bio101-syllabus-2024.pdf', 'Archive', 'application/pdf', 804000, 4],
  ['cell-division-diagram-v1.png', 'Images / Diagrams', 'image/png', 2100000, 8],
  ['lab-safety-draft.docx', 'Labs / Drafts', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 356000, 12],
  ['photosynthesis-notes.pptx', 'Slides / Week 4', 'application/vnd.openxmlformats-officedocument.presentationml.presentation', 8200000, 16],
  ['practice-quiz-key.pdf', 'Archive / Assessments', 'application/pdf', 1180000, 19],
  ['enzyme-data.csv', 'Labs / Data', 'text/csv', 76000, 23],
  ['osmosis-demo.mov', 'Media / Recordings', 'video/quicktime', 13700000, 26],
  ['ecology-worksheet-old.pdf', 'Archive', 'application/pdf', 420000, 30],
];
const linked = [
  ['course-syllabus.pdf', 'Course files', 'application/pdf', 365000, 'Syllabus', 'Course syllabus'],
  ['mitosis-lab.pdf', 'Labs', 'application/pdf', 930000, 'Assignment', 'Mitosis lab'],
  ['cell-structure.png', 'Images / Diagrams', 'image/png', 1300000, 'Page', 'Cell anatomy'],
  ['membrane-transport.mp4', 'Media', 'video/mp4', 6800000, 'Module', 'Week 3 / Membrane transport'],
  ['rubric-lab-report.pdf', 'Labs', 'application/pdf', 290000, 'Assignment', 'Lab report'],
  ['field-notes.docx', 'Labs', 'application/msword', 960000, 'Discussion', 'Field observations'],
  ['organelles-overview.pptx', 'Slides', 'application/vnd.ms-powerpoint', 5700000, 'Page', 'Organelles overview'],
  ['week-1-reading.pdf', 'Readings', 'application/pdf', 1200000, 'Module', 'Week 1 / Assigned reading'],
  ['lab-groups.csv', 'Labs / Data', 'text/csv', 18000, 'Announcement', 'Lab groups'],
  ['lab-safety-guide.pdf', 'Labs', 'application/pdf', 700000, 'Page', 'Lab safety'],
  ['enzyme-structure.jpg', 'Images', 'image/jpeg', 900000, 'Classic quiz', 'Enzymes and pH'],
  ['evolution-study-guide.pdf', 'Readings', 'application/pdf', 470000, 'Page', 'Exam study guides'],
  ['ecology-fieldwork.mp4', 'Media', 'video/mp4', 16000000, 'Assignment', 'Fieldwork reflection'],
  ['pond-sample-data.csv', 'Labs / Data', 'text/csv', 68000, 'Assignment', 'Pond sample analysis'],
  ['food-web.svg', 'Images / Diagrams', 'image/svg+xml', 72000, 'Page', 'Energy in ecosystems'],
];

function date(days) { return new Date(Date.UTC(2026, 10, 18 - days, 18)).toISOString(); }

export function sampleReport(scannedAt = '2026-11-18T18:00:00.000Z') {
  return {
    course: { code: 'BIO 101', name: 'Introduction to Biology' },
    scannedAt,
    incomplete: false,
    coverage: coverageNames.map((name, index) => ({ name, count: [1, 17, 28, 9, 12, 31, 6, 3, 10][index], failures: 0 })),
    files: [
      ...unused.map(([name, folder, type, size, days], i) => ({ id: 'U' + i, name, folder, type, size, updated: date(days), status: 'unused', references: [] })),
      ...linked.map(([name, folder, type, size, kind, title], i) => ({ id: 'L' + i, name, folder, type, size, updated: date(i + 1), status: 'linked', references: [{ kind, title }] })),
    ],
  };
}
