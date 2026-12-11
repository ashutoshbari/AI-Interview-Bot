export interface ArticleSection {
  heading: string;
  intro?: string;
  items?: Array<{ title: string; detail: string }>;
  paragraphs?: string[];
}

export interface PrepArticle {
  slug: string;
  title: string;
  seoTitle: string;
  description: string;
  category: string;
  readTime: string;
  keywords: string[];
  summary: string;
  sections: ArticleSection[];
  relatedLinks: Array<{ label: string; href: string }>;
}

const PYTHON_50_QA: Array<{ title: string; detail: string }> = [
  { title: '1. What is the difference between a list and a tuple in Python?', detail: 'Lists are mutable, ordered sequences using square brackets, while tuples are immutable, hashable (when elements are hashable), and slightly more memory-efficient.' },
  { title: '2. How does Python manage memory?', detail: 'Python uses a private heap managed by reference counting paired with a cyclic garbage collector to reclaim objects involved in reference cycles.' },
  { title: '3. What is the Global Interpreter Lock (GIL)?', detail: 'In CPython, the GIL is a mutex allowing only one thread to execute Python bytecode at a time per process, protecting internal memory structures but limiting CPU-bound multithreading.' },
  { title: '4. When should you use multiprocessing instead of threading?', detail: 'Use multiprocessing for CPU-bound tasks so each process gets its own Python interpreter and GIL, and threading or asyncio for I/O-bound workloads.' },
  { title: '5. What are *args and **kwargs?', detail: '*args collects extra positional arguments into a tuple, whereas **kwargs collects extra keyword arguments into a dictionary.' },
  { title: '6. Explain shallow copy vs. deep copy.', detail: 'copy.copy() creates a new outer container referencing the same nested objects; copy.deepcopy() recursively duplicates all nested objects.' },
  { title: '7. What is a Python decorator?', detail: 'A decorator is a callable that takes a function or class and returns a wrapped version, commonly used for logging, caching, auth checks, and timing.' },
  { title: '8. How do generators differ from regular functions?', detail: 'Generators use yield to produce items lazily one at a time, preserving state between iterations and using O(1) memory instead of materializing a full list.' },
  { title: '9. What is the difference between is and ==?', detail: '== compares object values (via __eq__), while is checks object identity (whether two references point to the exact same memory address).' },
  { title: '10. Explain Python list comprehensions and generator expressions.', detail: '[x*x for x in nums] builds a list eagerly; (x*x for x in nums) returns a lazy generator iterator.' },
  { title: '11. What are Python context managers (with statement)?', detail: 'Objects implementing __enter__ and __exit__ (or @contextlib.contextmanager) that guarantee deterministic resource cleanup such as closing files or DB connections.' },
  { title: '12. How does a Python dictionary work internally?', detail: 'dict is a compact hash table using open addressing. Keys must be hashable and implement consistent __hash__ and __eq__.' },
  { title: '13. What is the difference between @staticmethod and @classmethod?', detail: '@classmethod receives the class (cls) as its first argument and can access/modify class state; @staticmethod receives no implicit first argument.' },
  { title: '14. Explain Python MRO (Method Resolution Order).', detail: 'Python uses C3 linearization to compute a deterministic order (inspected via Class.__mro__) for resolving methods in multiple inheritance.' },
  { title: '15. What are dataclasses in Python?', detail: '@dataclass automatically generates __init__, __repr__, __eq__, and optional ordering/immutability (frozen=True) for data-holding classes.' },
  { title: '16. How do mutable default arguments cause bugs?', detail: 'Default parameter values are evaluated once at function definition time; using def f(items=[]): shares the same list across calls. Use None instead.' },
  { title: '17. What is the difference between __str__ and __repr__?', detail: '__str__ targets readable end-user output; __repr__ targets unambiguous developer/debugging representation.' },
  { title: '18. Explain async/await and asyncio in Python.', detail: 'asyncio runs a single-threaded event loop that cooperatively switches between coroutines suspended at await on non-blocking I/O.' },
  { title: '19. What are Python type hints and how are they enforced?', detail: 'Type annotations (PEP 484) document expected types for static checkers like mypy or pyright and runtime validators like Pydantic; Python itself does not enforce them at runtime.' },
  { title: '20. How do sets achieve O(1) average lookup?', detail: 'Sets are backed by hash tables storing unique hashable elements, enabling constant-time average membership checks with x in my_set.' },
  { title: '21. What is monkey patching?', detail: 'Dynamically modifying or extending a module, class, or method at runtime—useful in unit tests (e.g., pytest monkeypatch) but risky in production code.' },
  { title: '22. Explain * unpacking and dictionary merging.', detail: 'a, *rest = [1, 2, 3] unpacks sequences, and d1 | d2 (Python 3.9+) or {**d1, **d2} merges dictionaries.' },
  { title: '23. What is the difference between __new__ and __init__?', detail: '__new__ allocates and returns the new instance; __init__ initializes the already-created instance.' },
  { title: '24. How do you handle exceptions cleanly in Python?', detail: 'Catch specific exceptions rather than bare except:, use else for code that runs when no exception occurs, and finally for cleanup.' },
  { title: '25. What is a lambda function and when should you avoid it?', detail: 'An anonymous single-expression function. Avoid complex lambdas where a named def improves readability and stack traces.' },
  { title: '26. Explain Python closures.', detail: 'A nested function that remembers and accesses variables from its enclosing lexical scope even after the outer function has returned.' },
  { title: '27. What does __slots__ do?', detail: 'Declares fixed instance attributes, replacing the per-instance __dict__ to reduce memory footprint and speed up attribute access.' },
  { title: '28. How do virtual environments (venv) work?', detail: 'They isolate project dependencies and Python binaries from the global site-packages so different projects avoid version conflicts.' },
  { title: '29. What is the difference between sort() and sorted()?', detail: 'list.sort() sorts a list in place and returns None; sorted(iterable) works on any iterable and returns a new sorted list.' },
  { title: '30. Explain map, filter, and functools.reduce.', detail: 'map transforms items lazily, filter keeps items matching a predicate, and reduce folds an iterable into a single cumulative value.' },
  { title: '31. How do you profile slow Python code?', detail: 'Use cProfile or py-spy for CPU hotspots, tracemalloc for memory allocations, and timeit for micro-benchmarks.' },
  { title: '32. What is duck typing?', detail: 'Designing code around what methods/behaviors an object supports ("if it quacks like a duck") rather than strict inheritance checks.' },
  { title: '33. Explain ABC (Abstract Base Classes) in Python.', detail: 'Classes inheriting from abc.ABC with @abstractmethod enforce that subclasses implement required methods before instantiation.' },
  { title: '34. What is functools.lru_cache?', detail: 'A decorator that memoizes function return values keyed by arguments, ideal for pure functions and dynamic programming.' },
  { title: '35. How do FastAPI and Pydantic use Python type hints?', detail: 'FastAPI inspects function parameter annotations and Pydantic models to validate request payloads, serialize responses, and generate OpenAPI docs.' },
  { title: '36. What is the difference between bytes and str in Python 3?', detail: 'str stores Unicode text; bytes stores raw 8-bit octets. Convert between them explicitly using .encode() and .decode().' },
  { title: '37. Explain Python descriptors.', detail: 'Objects defining __get__, __set__, or __delete__ that customize attribute access—used behind the scenes by @property, methods, and ORMs.' },
  { title: '38. What is the walrus operator (:=)?', detail: 'Assignment expression (PEP 572) that assigns a value to a variable as part of an expression, such as while line := f.readline():.' },
  { title: '39. How does Python implement modules and packages?', detail: 'A module is a .py file; a package is a directory of modules (traditionally with __init__.py, or namespace packages without it).' },
  { title: '40. What is the difference between remove(), pop(), and del on a list?', detail: 'remove(val) deletes the first matching value, pop(idx) removes and returns the element at idx, and del removes by index or slice without returning.' },
  { title: '41. Explain structural pattern matching (match/case).', detail: 'Introduced in Python 3.10, match/case matches values, sequences, mappings, and class attributes cleanly with guard clauses.' },
  { title: '42. How do you prevent race conditions in Python?', detail: 'Use threading.Lock / RLock, asyncio.Lock for coroutines, or immutable message passing via queues.' },
  { title: '43. What is the difference between __iter__ and __next__?', detail: 'An iterable implements __iter__ returning an iterator; an iterator implements both __iter__ (returning self) and __next__ (raising StopIteration when exhausted).' },
  { title: '44. Why are strings immutable in Python?', detail: 'Immutability makes strings safe as dictionary keys, enables string interning optimizations, and prevents accidental shared-state mutation.' },
  { title: '45. How do you efficiently concatenate many strings?', detail: 'Collect parts in a list and call "".join(parts) in O(n) total time instead of repeated += inside a loop.' },
  { title: '46. What is pytest fixture scope?', detail: 'Controls how often a fixture runs—function (default), class, module, package, or session—to share expensive setup like DB connections.' },
  { title: '47. Explain weakref in Python.', detail: 'Creates references to objects without incrementing their reference count, preventing memory leaks in caches or observer registries.' },
  { title: '48. What is the difference between __getattr__ and __getattribute__?', detail: '__getattribute__ is called for every attribute lookup; __getattr__ is only called as a fallback when normal lookup fails.' },
  { title: '49. How do you structure a production Python API project?', detail: 'Separate config, database models, Pydantic schemas, service/business logic, routers, and automated pytest suites.' },
  { title: '50. How do you handle large files without exhausting RAM?', detail: 'Stream the file line-by-line or in fixed byte chunks using generators or aiofiles instead of calling .read() on the entire file.' },
];

const SQL_50_QA: Array<{ title: string; detail: string }> = [
  { title: '1. What is the difference between WHERE and HAVING?', detail: 'WHERE filters individual rows before grouping; HAVING filters grouped rows after GROUP BY and can reference aggregate functions.' },
  { title: '2. Explain INNER JOIN, LEFT JOIN, RIGHT JOIN, and FULL OUTER JOIN.', detail: 'INNER returns matching rows in both tables; LEFT keeps all left rows; RIGHT keeps all right rows; FULL OUTER keeps all rows from both.' },
  { title: '3. What is a primary key vs. a unique key?', detail: 'A table has at most one primary key (non-null, unique identifier); it can have multiple UNIQUE constraints, which in most engines allow NULLs.' },
  { title: '4. What is a foreign key?', detail: 'A column or set of columns referencing a primary/unique key in another table to enforce referential integrity.' },
  { title: '5. Explain database normalization (1NF, 2NF, 3NF).', detail: '1NF eliminates repeating groups; 2NF removes partial dependencies on composite keys; 3NF removes transitive non-key dependencies.' },
  { title: '6. When is denormalization appropriate?', detail: 'In read-heavy analytics or high-throughput APIs where avoiding expensive multi-table joins justifies controlled data duplication.' },
  { title: '7. How does a B-Tree index speed up queries?', detail: 'It stores sorted keys in a balanced tree so equality and range lookups run in O(log n) instead of O(n) full table scans.' },
  { title: '8. What is a composite index and why does column order matter?', detail: 'An index over (col_a, col_b) accelerates queries filtering on col_a or (col_a, col_b), following the leftmost prefix rule.' },
  { title: '9. What is a covering index?', detail: 'An index that includes all columns needed by a query, allowing the database to satisfy the query purely from the index without reading table heap pages.' },
  { title: '10. Explain clustered vs. non-clustered indexes.', detail: 'A clustered index defines the physical sort order of table rows (one per table); non-clustered indexes store pointers to rows separately.' },
  { title: '11. What is the difference between DELETE, TRUNCATE, and DROP?', detail: 'DELETE removes selected rows with row-level logging; TRUNCATE deallocates all rows quickly; DROP removes the entire table structure and data.' },
  { title: '12. Explain ACID properties.', detail: 'Atomicity (all-or-nothing), Consistency (valid constraints), Isolation (concurrent transactions do not corrupt each other), Durability (committed data survives crashes).' },
  { title: '13. What are SQL transaction isolation levels?', detail: 'Read Uncommitted, Read Committed, Repeatable Read, and Serializable—trading off concurrency against dirty, non-repeatable, and phantom reads.' },
  { title: '14. What is a deadlock and how do you prevent it?', detail: 'Two transactions waiting on locks held by each other. Prevent by acquiring locks in a consistent order, keeping transactions short, and indexing foreign keys.' },
  { title: '15. Explain ROW_NUMBER(), RANK(), and DENSE_RANK().', detail: 'ROW_NUMBER assigns unique sequential numbers; RANK leaves gaps after ties; DENSE_RANK assigns consecutive ranks without gaps.' },
  { title: '16. What is a CTE (Common Table Expression)?', detail: 'A named temporary result set defined with WITH that improves query readability and supports recursive hierarchical queries.' },
  { title: '17. When should you use EXISTS instead of IN?', detail: 'EXISTS short-circuits on the first match and handles NULLs safely in correlated subqueries; IN can behave unexpectedly if the subquery returns NULL.' },
  { title: '18. What is the difference between UNION and UNION ALL?', detail: 'UNION removes duplicate rows (requiring a sort/hash step); UNION ALL keeps all rows and is significantly faster.' },
  { title: '19. How do you find the second highest salary in SQL?', detail: 'Use DENSE_RANK() OVER (ORDER BY salary DESC) or SELECT MAX(salary) FROM employees WHERE salary < (SELECT MAX(salary) FROM employees).' },
  { title: '20. How do you detect and remove duplicate rows?', detail: 'Use GROUP BY ... HAVING COUNT(*) > 1 to detect, or a CTE with ROW_NUMBER() OVER (PARTITION BY key ORDER BY id) to delete duplicates.' },
  { title: '21. What is SQL injection and how do you prevent it?', detail: 'Malicious SQL injected via untrusted input. Prevent it completely using parameterized queries / prepared statements, never string concatenation.' },
  { title: '22. Explain EXPLAIN / EXPLAIN ANALYZE.', detail: 'Displays the query planner’s execution plan (Seq Scan vs. Index Scan, join type, cost, and actual runtime rows) to diagnose slow queries.' },
  { title: '23. What is the N+1 query problem?', detail: 'Executing 1 query for N parent records followed by N separate queries for child records. Fix with JOINs, IN batching, or eager loading.' },
  { title: '24. Compare COUNT(*), COUNT(1), and COUNT(column).', detail: 'COUNT(*) and COUNT(1) count all rows including NULLs; COUNT(column) counts only rows where that column is NOT NULL.' },
  { title: '25. What is COALESCE() and NULLIF()?', detail: 'COALESCE returns the first non-null argument; NULLIF(a, b) returns NULL if a = b (useful to prevent division by zero).' },
  { title: '26. Explain LEAD() and LAG() window functions.', detail: 'LEAD accesses a following row and LAG accesses a preceding row within the same partition without a self-join.' },
  { title: '27. What is a database view vs. a materialized view?', detail: 'A regular view runs its underlying query dynamically on read; a materialized view caches results on disk and must be refreshed.' },
  { title: '28. Explain optimistic vs. pessimistic locking.', detail: 'Pessimistic locking uses SELECT ... FOR UPDATE; optimistic locking checks a version/timestamp column on UPDATE and retries on conflict.' },
  { title: '29. What is partitioning vs. sharding?', detail: 'Partitioning splits a table inside one database instance (e.g., by date); sharding distributes data horizontally across multiple servers.' },
  { title: '30. Why does SELECT * hurt performance?', detail: 'It transfers unnecessary columns over the network, prevents covering index scans, and can break code when schemas evolve.' },
  { title: '31. How do functions on indexed columns affect performance?', detail: 'Wrapping an indexed column like WHERE LOWER(email) = ... prevents using a standard B-tree index unless you create an expression index.' },
  { title: '32. What is a self-join?', detail: 'Joining a table to itself—commonly used for employee-manager hierarchies or comparing consecutive events.' },
  { title: '33. Explain CHECK constraints.', detail: 'Table rules (e.g., CHECK (score >= 0 AND score <= 100)) that reject invalid data at the database layer.' },
  { title: '34. What is MVCC (Multi-Version Concurrency Control)?', detail: 'Used by PostgreSQL to let readers see a consistent snapshot without blocking writers, and writers without blocking readers.' },
  { title: '35. How do you paginate large tables efficiently?', detail: 'Prefer keyset/cursor pagination (WHERE id > last_seen_id LIMIT 20) over large OFFSET, which scans and discards skipped rows.' },
  { title: '36. What is a surrogate key vs. a natural key?', detail: 'A natural key comes from domain data (e.g., email); a surrogate key is system-generated (e.g., auto-increment ID or UUID) and never changes.' },
  { title: '37. Explain GROUPING SETS, ROLLUP, and CUBE.', detail: 'Extensions to GROUP BY that compute subtotals and grand totals across multiple grouping combinations in a single scan.' },
  { title: '38. What causes a full table scan even when an index exists?', detail: 'Low selectivity, functions on the indexed column, leading wildcard LIKE "%abc", implicit type casts, or stale table statistics.' },
  { title: '39. How does PostgreSQL JSONB differ from JSON?', detail: 'JSONB stores parsed binary JSON, supports GIN indexing, and is faster to query at the cost of slight write-time parsing overhead.' },
  { title: '40. What is a trigger and when should you avoid it?', detail: 'A procedure that runs automatically on INSERT/UPDATE/DELETE. Overusing triggers hides business logic and complicates debugging.' },
  { title: '41. Explain CROSS JOIN.', detail: 'Produces the Cartesian product of two tables (every row of A paired with every row of B).' },
  { title: '42. What is the difference between CHAR and VARCHAR?', detail: 'CHAR is fixed-length and space-padded; VARCHAR is variable-length and stores only actual characters plus length metadata.' },
  { title: '43. How do you calculate a running total in SQL?', detail: 'Use SUM(amount) OVER (ORDER BY created_at ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW).' },
  { title: '44. What is write-ahead logging (WAL)?', detail: 'Recording changes in an append-only log before modifying data pages so the database can recover cleanly after crashes.' },
  { title: '45. How do you handle NULL comparisons in SQL?', detail: 'Never use = NULL or != NULL; always use IS NULL, IS NOT NULL, or IS DISTINCT FROM.' },
  { title: '46. What is a partial index?', detail: 'An index built only over rows matching a WHERE predicate (e.g., WHERE status = "ACTIVE"), keeping the index small and fast.' },
  { title: '47. Explain connection pooling.', detail: 'Reusing a pool of open database connections across requests (e.g., PgBouncer or SQLAlchemy pools) to avoid expensive TCP/auth handshakes.' },
  { title: '48. What is read-replica lag?', detail: 'The brief delay between a write committing on the primary database and replicating to read replicas, causing stale reads if not handled.' },
  { title: '49. How do you safely run zero-downtime schema migrations?', detail: 'Use expand-and-contract steps: add nullable columns first, backfill in batches, deploy code, then enforce NOT NULL or drop old columns.' },
  { title: '50. When would you choose PostgreSQL over a NoSQL store?', detail: 'When you need strong relational integrity, ACID transactions, complex joins, ad-hoc analytics, and predictable schema evolution.' },
];

export const PREP_ARTICLES: PrepArticle[] = [
  {
    slug: 'top-50-python-interview-questions-and-answers',
    title: 'Top 50 Python Interview Questions and Answers',
    seoTitle: 'Top 50 Python Interview Questions and Answers | ASHVANCE TECH',
    description:
      'Master the top 50 Python interview questions and concise answers covering memory management, GIL, async/await, decorators, FastAPI, and performance.',
    category: 'Python Engineering',
    readTime: '14 min read',
    keywords: [
      'Python Interview Questions',
      'Python Technical Interview',
      'AI Online Interview Practice',
      'Software Engineer Interview Practice',
    ],
    summary:
      'A practical, structured collection of 50 frequently asked Python interview questions covering fundamentals, internals, concurrency, and production backend patterns.',
    sections: [
      {
        heading: 'Core Python, Memory, OOP, Async & Production Patterns (Q1–Q50)',
        intro:
          'Review each question below and practice explaining your reasoning aloud—clarity and trade-off awareness matter just as much as syntax.',
        items: PYTHON_50_QA,
      },
    ],
    relatedLinks: [
      { label: 'Practice Python Questions Live', href: '/technical-interview-preparation' },
      { label: 'Start Resume-Based AI Interview', href: '/' },
    ],
  },
  {
    slug: 'top-50-sql-interview-questions-and-answers',
    title: 'Top 50 SQL Interview Questions and Answers',
    seoTitle: 'Top 50 SQL Interview Questions and Answers | ASHVANCE TECH',
    description:
      'Prepare for backend and data interviews with the top 50 SQL interview questions and answers covering joins, indexes, window functions, ACID, and tuning.',
    category: 'Databases & SQL',
    readTime: '14 min read',
    keywords: [
      'SQL Interview Questions',
      'Database Interview Preparation',
      'Technical Interview Preparation',
      'Online Interview Practice',
    ],
    summary:
      'Fifty essential SQL and relational database questions spanning joins, query optimization, indexing, concurrency control, and real-world schema design.',
    sections: [
      {
        heading: 'SQL Queries, Indexing, Transactions & Optimization (Q1–Q50)',
        intro:
          'Strong candidates connect SQL syntax to execution plans, locking behavior, and data modeling trade-offs.',
        items: SQL_50_QA,
      },
    ],
    relatedLinks: [
      { label: 'Explore Technical Interview Tracks', href: '/technical-interview-preparation' },
      { label: 'Take an AI Mock Interview', href: '/ai-mock-interview' },
    ],
  },
  {
    slug: 'software-engineer-interview-preparation-guide',
    title: 'Software Engineer Interview Preparation Guide',
    seoTitle: 'Software Engineer Interview Preparation Guide | ASHVANCE TECH',
    description:
      'A complete software engineer interview preparation roadmap covering resume storytelling, coding fundamentals, system design, and behavioral rounds.',
    category: 'Career Roadmap',
    readTime: '8 min read',
    keywords: [
      'Software Engineer Interview Practice',
      'Technical Interview Preparation',
      'Online Mock Interview',
    ],
    summary:
      'Structure your software engineering interview prep across four pillars: resume deep dives, core CS fundamentals, practical system design, and behavioral clarity.',
    sections: [
      {
        heading: '1. Audit Your Resume Before Interviewers Do',
        paragraphs: [
          'Every bullet point on your resume is an invitation for a deep-dive question. Before your interview, prepare a 60-second architecture summary, two concrete bottlenecks you solved, and one trade-off you would revisit for every major project listed.',
        ],
      },
      {
        heading: '2. Master Core Data Structures & Complexity Trade-Offs',
        paragraphs: [
          'Focus on hash maps, trees, graphs, sliding windows, two-pointer techniques, and recursion/dynamic programming. Always state time and space complexity aloud before writing or explaining code.',
        ],
      },
      {
        heading: '3. Practice System Design with Real Constraints',
        paragraphs: [
          'Clarify requirements, estimate read/write ratios, define your data model, add caching and asynchronous queues where latency demands it, and discuss monitoring and failure recovery.',
        ],
      },
      {
        heading: '4. Rehearse Spoken Delivery with Mock Interviews',
        paragraphs: [
          'Reading notes silently feels very different from answering follow-up questions out loud under time pressure. Running adaptive voice mock interviews highlights filler habits, rushed explanations, and missing technical depth.',
        ],
      },
    ],
    relatedLinks: [
      { label: 'How Smart Interview AI Works', href: '/how-it-works' },
      { label: 'Start Your AI Interview', href: '/' },
    ],
  },
  {
    slug: 'ai-and-machine-learning-interview-questions',
    title: 'AI and Machine Learning Interview Questions',
    seoTitle: 'AI and Machine Learning Interview Questions | ASHVANCE TECH',
    description:
      'Essential AI and Machine Learning interview questions covering bias-variance trade-off, transformers, RAG, evaluation metrics, and LLM latency.',
    category: 'AI & Machine Learning',
    readTime: '9 min read',
    keywords: [
      'AI Machine Learning Interview Questions',
      'Technical Interview Preparation',
      'AI Interview Practice',
    ],
    summary:
      'Key conceptual and applied questions tested in AI, ML, and LLM engineering interviews—from classical modeling to modern retrieval-augmented systems.',
    sections: [
      {
        heading: 'Core Machine Learning & LLM Questions',
        items: [
          {
            title: 'Bias-Variance Trade-off',
            detail: 'High bias underfits data with overly simple assumptions; high variance overfits training noise. Regularization, cross-validation, and ensembling help balance both.',
          },
          {
            title: 'Precision vs. Recall vs. F1 Score',
            detail: 'Prioritize precision when false positives are costly (spam/fraud blocks) and recall when false negatives are dangerous (medical screening).',
          },
          {
            title: 'Data Leakage Prevention',
            detail: 'Always fit scalers, encoders, and feature selectors strictly on training folds before transforming validation or test splits.',
          },
          {
            title: 'How RAG (Retrieval-Augmented Generation) Works',
            detail: 'Chunk documents, embed into a vector index, retrieve top-k relevant context (often paired with keyword/BM25 reranking), and ground the LLM prompt to reduce hallucinations.',
          },
          {
            title: 'Optimizing LLM Inference Latency',
            detail: 'Stream tokens via SSE, keep system prompts concise, pick right-sized models for classification vs. reasoning, and parallelize independent tool/database calls.',
          },
        ],
      },
    ],
    relatedLinks: [
      { label: 'Technical Interview Prep Hub', href: '/technical-interview-preparation' },
      { label: 'Practice with Smart Interview AI', href: '/' },
    ],
  },
  {
    slug: 'how-to-prepare-for-an-hr-interview',
    title: 'How to Prepare for an HR Interview',
    seoTitle: 'How to Prepare for an HR Interview | ASHVANCE TECH',
    description:
      'Learn how to answer HR and behavioral interview questions clearly using the STAR framework, role alignment, and authentic ownership stories.',
    category: 'HR & Behavioral',
    readTime: '7 min read',
    keywords: [
      'HR Interview Practice',
      'Online Interview Practice',
      'Behavioral Interview Preparation',
    ],
    summary:
      'HR and behavioral rounds evaluate communication clarity, ownership, conflict resolution, and motivation. Structure every story so interviewers remember your impact.',
    sections: [
      {
        heading: 'Use the STAR Method Without Sounding Scripted',
        paragraphs: [
          'Keep Situation and Task to 20% of your answer, spend 60% on the specific Actions you took, and close with 20% measurable Results or lessons learned.',
        ],
      },
      {
        heading: 'High-Frequency HR & Behavioral Prompts',
        items: [
          {
            title: 'Tell me about yourself',
            detail: 'Deliver a 60–90 second arc: current focus, two relevant engineering achievements, and why this role is the logical next step.',
          },
          {
            title: 'Describe a disagreement with a teammate',
            detail: 'Focus on data, shared user goals, active listening, and how you converged on a workable technical compromise.',
          },
          {
            title: 'Tell me about a mistake or production failure',
            detail: 'Own the root cause directly, explain how you mitigated impact, and highlight the safeguard or test you added afterward.',
          },
        ],
      },
    ],
    relatedLinks: [
      { label: 'Online Interview Practice', href: '/online-interview-practice' },
      { label: 'Start Interview Now', href: '/' },
    ],
  },
  {
    slug: 'how-ai-mock-interviews-work',
    title: 'How AI Mock Interviews Work',
    seoTitle: 'How AI Mock Interviews Work | ASHVANCE TECH',
    description:
      'Discover how modern AI mock interview platforms parse resumes, run real-time voice conversations, ask adaptive follow-ups, and score responses.',
    category: 'Platform Guide',
    readTime: '6 min read',
    keywords: [
      'How AI Mock Interviews Work',
      'AI Mock Interview',
      'ASHVANCE TECH Smart Interview AI',
    ],
    summary:
      'A behind-the-scenes look at how ASHVANCE TECH Smart Interview AI combines resume intelligence, low-latency voice interaction, and structured scoring.',
    sections: [
      {
        heading: '1. Resume & Role Grounding',
        paragraphs: [
          'Instead of pulling random generic trivia, Smart Interview AI parses your uploaded PDF or DOCX resume to tailor questions to your actual languages, frameworks, and projects.',
        ],
      },
      {
        heading: '2. Multi-Stage Conversational Flow',
        paragraphs: [
          'Sessions progress naturally through introduction, background, project deep dive, technical fundamentals, problem solving, behavioral scenarios, and closing questions.',
        ],
      },
      {
        heading: '3. Real-Time Speech & Smart Turn-Taking',
        paragraphs: [
          'Voice activity detection and smart pause timing let you think mid-sentence without getting interrupted, while neural text-to-speech and live talking-head video keep the cadence conversational.',
        ],
      },
      {
        heading: '4. Multi-Dimensional Evaluation & Scorecard',
        paragraphs: [
          'Responses are evaluated across technical accuracy, clarity, depth, and communication, compiling an actionable scorecard with strengths, growth areas, and a downloadable PDF report.',
        ],
      },
    ],
    relatedLinks: [
      { label: 'See Full Platform Workflow', href: '/how-it-works' },
      { label: 'Try an AI Mock Interview', href: '/ai-mock-interview' },
    ],
  },
  {
    slug: 'how-to-explain-your-projects-in-an-interview',
    title: 'How to Explain Your Projects in an Interview',
    seoTitle: 'How to Explain Your Projects in an Interview | ASHVANCE TECH',
    description:
      'A repeatable 4-step framework for explaining your software projects clearly in technical interviews—problem, architecture, your ownership, and impact.',
    category: 'Communication',
    readTime: '6 min read',
    keywords: [
      'Explain Projects in Interview',
      'Resume Based Interview Questions',
      'Technical Interview Preparation',
    ],
    summary:
      'Many strong builders undersell their work by listing tech stacks instead of engineering decisions. Use this 4-part structure to make every project stand out.',
    sections: [
      {
        heading: 'The 4-Part Project Explanation Blueprint',
        items: [
          {
            title: '1. Problem & Context (15 seconds)',
            detail: 'State who the users were, what problem existed, and what constraint mattered most (latency, accuracy, cost, or reliability).',
          },
          {
            title: '2. High-Level Architecture (30 seconds)',
            detail: 'Describe how data flows from client to API, database, cache, or AI service, and why you chose that stack.',
          },
          {
            title: '3. Your Specific Technical Challenge (45 seconds)',
            detail: 'Zoom into one hard bug, race condition, schema bottleneck, or trade-off you personally solved.',
          },
          {
            title: '4. Outcome & Next Iteration (15 seconds)',
            detail: 'Share concrete results or improvements you observed, plus what you would optimize at 10x scale.',
          },
        ],
      },
    ],
    relatedLinks: [
      { label: 'Practice Project Deep-Dives', href: '/online-interview-practice' },
      { label: 'Upload Resume & Start', href: '/' },
    ],
  },
  {
    slug: 'common-technical-interview-mistakes',
    title: 'Common Technical Interview Mistakes',
    seoTitle: 'Common Technical Interview Mistakes to Avoid | ASHVANCE TECH',
    description:
      'Avoid the most common technical interview mistakes: jumping in without clarifying, ignoring edge cases, skipping trade-offs, and vague project answers.',
    category: 'Interview Strategy',
    readTime: '6 min read',
    keywords: [
      'Technical Interview Mistakes',
      'Practice Technical Interview Online',
      'AI Interview Practice',
    ],
    summary:
      'Knowing the material is only half the interview. Avoiding these six frequent mistakes immediately improves your technical and communication scores.',
    sections: [
      {
        heading: '6 Mistakes That Lower Interview Scores',
        items: [
          {
            title: '1. Answering Before Clarifying Constraints',
            detail: 'Always confirm input scale, expected latency, or edge-case assumptions before locking into a solution.',
          },
          {
            title: '2. Going Silent While Thinking',
            detail: 'Narrate your thought process briefly so the interviewer understands the options you are weighing.',
          },
          {
            title: '3. Saying "We" Without Explaining Your Ownership',
            detail: 'In team projects, clarify which APIs, schemas, components, or debugging efforts you personally built.',
          },
          {
            title: '4. Memorizing Buzzwords Without Trade-Offs',
            detail: 'Never mention Redis, Kafka, or microservices unless you can explain when you would NOT use them.',
          },
          {
            title: '5. Ignoring Error Handling and Edge Cases',
            detail: 'Address empty inputs, timeouts, retries, and invalid states proactively.',
          },
          {
            title: '6. Not Practicing Out Loud Before Real Rounds',
            detail: 'Verbalizing technical answers under realistic pacing exposes gaps early—run mock sessions before high-stakes interviews.',
          },
        ],
      },
    ],
    relatedLinks: [
      { label: 'Explore Interview Prep Guides', href: '/interview-preparation' },
      { label: 'Start Free AI Practice', href: '/' },
    ],
  },
];

export function getArticleBySlug(slug: string): PrepArticle | undefined {
  return PREP_ARTICLES.find((a) => a.slug === slug);
}
