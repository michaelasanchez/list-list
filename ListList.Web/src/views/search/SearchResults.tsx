import { Fragment, type ReactNode } from 'react';
import { Spinner } from 'react-bootstrap';
import * as styles from './SearchResults.module.scss';

export interface SearchResult {
  id: string;
  partitionId: string;
  label: string;
  description: string;
  path: string[];
}

interface Props {
  results: SearchResult[];
  query: string;
  navigate: (token?: string, selectedId?: string) => void;
  loading: boolean;
  syncing: boolean;
}

const highlightMatches = (text: string, query: string): ReactNode => {
  const normalizedQuery = query.trim().toLowerCase();
  if (!normalizedQuery) return text;

  const normalizedText = text.toLowerCase();
  const matches: ReactNode[] = [];
  let startIndex = 0;
  let matchIndex = normalizedText.indexOf(normalizedQuery, startIndex);

  while (matchIndex !== -1) {
    if (matchIndex > startIndex) {
      matches.push(text.slice(startIndex, matchIndex));
    }

    const matchEnd = matchIndex + normalizedQuery.length;
    matches.push(
      <mark className={styles.SearchResultMatch} key={matchIndex}>
        {text.slice(matchIndex, matchEnd)}
      </mark>,
    );
    startIndex = matchEnd;
    matchIndex = normalizedText.indexOf(normalizedQuery, startIndex);
  }

  if (startIndex === 0) return text;
  if (startIndex < text.length) matches.push(text.slice(startIndex));

  return matches;
};

export const SearchResults: React.FC<Props> = ({
  results,
  query,
  navigate,
  loading,
  syncing,
}) => (
  <div className={styles.SearchResults}>
    {results.length ? (
      results.map((result) => (
        <div className={styles.SearchResult} key={result.id}>
          <button
            type="button"
            onClick={() =>
              navigate(
                result.id === result.partitionId
                  ? result.id
                  : result.partitionId,
                result.id === result.partitionId ? undefined : result.id,
              )
            }
          >
            {result.path.length > 0 && (
              <small className={styles.SearchResultPath}>
                {result.path.map((part, index) => (
                  <Fragment key={`${index}-${part}`}>
                    {index > 0 && (
                      <span className={styles.SearchResultPathSeparator}>/</span>
                    )}
                    <span className={styles.SearchResultPathPart}>{part}</span>
                  </Fragment>
                ))}
              </small>
            )}

            <span className={styles.SearchResultContent}>
              <span className={styles.SearchResultLabel}>
                {result.label
                  ? highlightMatches(result.label, query)
                  : 'Untitled'}
              </span>

              {result.description && (
                <small className={styles.SearchResultDescription}>
                  {highlightMatches(result.description, query)}
                </small>
              )}
            </span>
          </button>
        </div>
      ))
    ) : loading || syncing ? (
      <Spinner animation="border" size="sm" />
    ) : (
      <div className={styles.SearchEmpty}>No matching lists or items.</div>
    )}
  </div>
);
