import { IsNotEmpty, IsString, Matches, MaxLength } from 'class-validator';

export class IngestDocumentDto {
  /** Stable identifier for the document, such as a help-center slug. Re-ingesting the same source replaces it. */
  @IsString()
  @Matches(/^[a-z0-9][a-z0-9/_.-]{0,199}$/i, { message: 'source must be a slug of letters, digits, / _ . -' })
  source!: string;

  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  /** Markdown body. */
  @IsString()
  @IsNotEmpty()
  @MaxLength(200_000)
  content!: string;
}
